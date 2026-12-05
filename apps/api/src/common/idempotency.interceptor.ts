import { randomUUID } from 'node:crypto';
import {
  CallHandler,
  ConflictException,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
  OnModuleDestroy,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Request } from 'express';
import IORedis from 'ioredis';
import { Observable, from, of, throwError } from 'rxjs';
import { catchError, finalize, mergeMap } from 'rxjs/operators';

const DONE_TTL_MS = 86_400_000;

const MARK_DONE_LUA = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  redis.call('SET', KEYS[1], ARGV[2], 'PX', tonumber(ARGV[3]))
  return 1
end
return 0
`;

const RENEW_LOCK_LUA = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('PEXPIRE', KEYS[1], tonumber(ARGV[2]))
end
return 0
`;

const RELEASE_LOCK_LUA = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
`;

type CachedRecord =
  | { state: 'PENDING'; token: string }
  | { state: 'DONE'; body: unknown };

@Injectable()
export class IdempotencyInterceptor
  implements NestInterceptor, OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(IdempotencyInterceptor.name);
  private redis: IORedis | null = null;

  private get pendingTtlMs(): number {
    const raw = Number(process.env.IDEMPOTENCY_PENDING_TTL_MS);
    return Number.isFinite(raw) && raw >= 200 ? raw : 60_000;
  }

  get heartbeatMs(): number {
    const ttl = this.pendingTtlMs;
    const maxSafe = Math.max(50, Math.floor(ttl / 2));
    const defaultHeartbeat = Math.max(50, Math.floor(ttl / 3));
    const raw = Number(process.env.IDEMPOTENCY_HEARTBEAT_MS);
    if (Number.isFinite(raw) && raw >= 50) {
      if (raw > maxSafe) {
        this.logger.warn(
          `IDEMPOTENCY_HEARTBEAT_MS (${raw}ms) exceeds safe threshold for TTL (${ttl}ms); clamping to ${maxSafe}ms.`,
        );
        return maxSafe;
      }
      return raw;
    }
    return defaultHeartbeat;
  }

  async onModuleInit() {
    const redisUrl = process.env.REDIS_URL || 'redis://localhost:6381';
    const client = new IORedis(redisUrl, {
      maxRetriesPerRequest: 1,
      lazyConnect: true,
      retryStrategy: () => null,
    });
    client.on('error', () => {});
    try {
      await client.connect();
      this.redis = client;
    } catch {
      this.logger.warn(
        'Redis unavailable; idempotency-key requests will fail explicitly with 503 rather than falling back to process-local memory.',
      );
      this.redis = null;
    }
  }

  async onModuleDestroy() {
    await this.redis?.quit().catch(() => {});
  }

  private getReadyRedis(): IORedis {
    if (!this.redis || this.redis.status !== 'ready') {
      throw new ServiceUnavailableException(
        'Idempotency store (Redis) is unavailable; cross-instance deduplication cannot be guaranteed',
      );
    }
    return this.redis;
  }

  async tryClaimPending(key: string, token: string): Promise<string | null> {
    const redis = this.getReadyRedis();
    const pendingRaw = JSON.stringify({
      state: 'PENDING',
      token,
    } satisfies CachedRecord);
    const res = await redis.set(key, pendingRaw, 'PX', this.pendingTtlMs, 'NX');
    return res === 'OK' ? pendingRaw : null;
  }

  async renewClaim(key: string, expectedPendingRaw: string): Promise<boolean> {
    const redis = this.getReadyRedis();
    const renewed = await redis.eval(
      RENEW_LOCK_LUA,
      1,
      key,
      expectedPendingRaw,
      String(this.pendingTtlMs),
    );
    return Number(renewed) === 1;
  }

  async getRecord(key: string): Promise<CachedRecord | null> {
    const redis = this.getReadyRedis();
    const raw = await redis.get(key);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as CachedRecord;
    } catch {
      return null;
    }
  }

  async markDone(key: string, expectedPendingRaw: string, body: unknown): Promise<boolean> {
    const redis = this.getReadyRedis();
    const doneRaw = JSON.stringify({ state: 'DONE', body } satisfies CachedRecord);
    const updated = await redis.eval(
      MARK_DONE_LUA,
      1,
      key,
      expectedPendingRaw,
      doneRaw,
      String(DONE_TTL_MS),
    );
    return Number(updated) === 1;
  }

  async releaseClaim(key: string, expectedPendingRaw: string): Promise<boolean> {
    const redis = this.getReadyRedis();
    const deleted = await redis.eval(RELEASE_LOCK_LUA, 1, key, expectedPendingRaw);
    return Number(deleted) === 1;
  }

  async intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Promise<Observable<unknown>> {
    const req = context.switchToHttp().getRequest<Request & { user?: { id: string } }>();
    if (!['POST', 'PATCH', 'DELETE'].includes(req.method)) {
      return next.handle();
    }

    const rawKey = req.headers['x-idempotency-key'];
    const idempotencyKey = Array.isArray(rawKey) ? rawKey[0] : rawKey;
    if (!idempotencyKey || !idempotencyKey.trim()) {
      return next.handle();
    }

    const actor = req.user?.id || 'anon';
    const cacheKey = `grocify:idem:${actor}:${req.method}:${req.originalUrl}:${idempotencyKey.trim()}`;
    const ownerToken = randomUUID();

    const claimedPendingRaw = await this.tryClaimPending(cacheKey, ownerToken);
    if (!claimedPendingRaw) {
      const existing = await this.getRecord(cacheKey);
      if (existing?.state === 'DONE') {
        return of(existing.body);
      }
      throw new ConflictException('Duplicate request is currently in progress');
    }

    const heartbeat = setInterval(() => {
      void this.renewClaim(cacheKey, claimedPendingRaw)
        .then((ok) => {
          if (!ok) clearInterval(heartbeat);
        })
        .catch(() => {});
    }, this.heartbeatMs);
    heartbeat.unref?.();

    return next.handle().pipe(
      mergeMap((body) =>
        from(
          this.markDone(cacheKey, claimedPendingRaw, body)
            .catch(() => this.releaseClaim(cacheKey, claimedPendingRaw).catch(() => false))
            .then(() => body),
        ),
      ),
      catchError((err) =>
        from(this.releaseClaim(cacheKey, claimedPendingRaw).catch(() => false)).pipe(
          mergeMap(() => throwError(() => err)),
        ),
      ),
      finalize(() => {
        clearInterval(heartbeat);
      }),
    );
  }
}
