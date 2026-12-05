import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  ServiceUnavailableException,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import IORedis from 'ioredis';

export type RateLimitScope = 'auth' | 'import';

export const RATE_LIMIT_SCOPE_KEY = 'rate_limit_scope';
export const RateLimit = (scope: RateLimitScope) =>
  SetMetadata(RATE_LIMIT_SCOPE_KEY, scope);

const RATE_LIMIT_LUA = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('PEXPIRE', KEYS[1], tonumber(ARGV[1]))
end
local pttl = redis.call('PTTL', KEYS[1])
if pttl < 0 then
  redis.call('PEXPIRE', KEYS[1], tonumber(ARGV[1]))
  pttl = tonumber(ARGV[1])
end
return { current, pttl }
`;

function parsePositiveInt(raw: string | undefined, fallback: number, min: number): number {
  const num = Number(raw);
  return Number.isFinite(num) && num >= min ? Math.floor(num) : fallback;
}

@Injectable()
export class RateLimitGuard implements CanActivate, OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RateLimitGuard.name);
  private redis: IORedis | null = null;
  private connectPromise: Promise<void> | null = null;
  private lastConnectAttemptAt = 0;

  constructor(private readonly reflector: Reflector) {}

  private createRedisClient(): IORedis {
    const redisUrl = process.env.REDIS_URL || 'redis://localhost:6381';
    const client = new IORedis(redisUrl, {
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      connectTimeout: 1000,
      lazyConnect: true,
      retryStrategy: (times) => Math.min(times * 250, 2000),
    });
    client.on('error', () => {});
    client.on('ready', () => {
      this.logger.log('Rate limit Redis store connected and ready.');
    });
    return client;
  }

  private async ensureConnected(): Promise<void> {
    if (this.redis && this.redis.status !== 'end' && this.redis.status !== 'wait') {
      return;
    }
    if (this.connectPromise) {
      return this.connectPromise;
    }
    const now = Date.now();
    if (now - this.lastConnectAttemptAt < 500) {
      return;
    }
    this.lastConnectAttemptAt = now;

    if (!this.redis || this.redis.status === 'end') {
      this.redis = this.createRedisClient();
    }

    const client = this.redis;
    this.connectPromise = client
      .connect()
      .catch(() => {
        this.logger.warn(
          'Redis unavailable; rate-limited requests will fail with 503 until Redis recovers.',
        );
      })
      .finally(() => {
        this.connectPromise = null;
      });

    return this.connectPromise;
  }

  async onModuleInit() {
    await this.ensureConnected();
  }

  async onModuleDestroy() {
    if (this.redis) {
      await this.redis.quit().catch(() => {});
      this.redis = null;
    }
  }

  private getConfig(scope: RateLimitScope): { max: number; windowMs: number } {
    if (scope === 'auth') {
      return {
        max: parsePositiveInt(process.env.RATE_LIMIT_AUTH_MAX, 20, 1),
        windowMs: parsePositiveInt(process.env.RATE_LIMIT_AUTH_WINDOW_MS, 60_000, 100),
      };
    }
    return {
      max: parsePositiveInt(process.env.RATE_LIMIT_IMPORT_MAX, 20, 1),
      windowMs: parsePositiveInt(process.env.RATE_LIMIT_IMPORT_WINDOW_MS, 60_000, 100),
    };
  }

  private resolveClientKey(req: Request & { user?: { id?: string } }): string {
    if (req.user?.id) {
      return `user:${req.user.id}`;
    }
    // req.ip is the socket address unless main.ts enables Express trust proxy.
    const ip = (req.ip || req.socket?.remoteAddress || 'unknown').trim();
    return `ip:${ip}`;
  }

  private async consume(key: string, windowMs: number): Promise<{ count: number; pttl: number }> {
    await this.ensureConnected();
    if (!this.redis || this.redis.status !== 'ready') {
      throw new ServiceUnavailableException(
        'Rate limit store (Redis) is unavailable; request limits cannot be enforced safely',
      );
    }
    try {
      const result = (await this.redis.eval(
        RATE_LIMIT_LUA,
        1,
        key,
        String(windowMs),
      )) as [number | string, number | string];
      return {
        count: Number(result[0]),
        pttl: Math.max(1, Number(result[1])),
      };
    } catch (error) {
      this.logger.warn(
        `Redis rate-limit command failed; returning 503 instead of a process-local counter (${
          error instanceof Error ? error.message : 'unknown error'
        }).`,
      );
      throw new ServiceUnavailableException(
        'Rate limit store (Redis) is unavailable; request limits cannot be enforced safely',
      );
    }
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (process.env.RATE_LIMIT_ENABLED === 'false') {
      return true;
    }

    const scope = this.reflector.getAllAndOverride<RateLimitScope | undefined>(
      RATE_LIMIT_SCOPE_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!scope) {
      return true;
    }

    const http = context.switchToHttp();
    const req = http.getRequest<Request & { user?: { id?: string } }>();
    const res = http.getResponse<Response>();

    const { max, windowMs } = this.getConfig(scope);
    const clientKey = this.resolveClientKey(req);
    const redisKey = `ratelimit:${scope}:${clientKey}`;
    const { count, pttl } = await this.consume(redisKey, windowMs);

    const remaining = Math.max(0, max - count);
    const resetEpochSec = Math.ceil((Date.now() + pttl) / 1000);
    res.setHeader('X-RateLimit-Limit', String(max));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(resetEpochSec));

    if (count > max) {
      const retryAfterSeconds = Math.max(1, Math.ceil(pttl / 1000));
      res.setHeader('Retry-After', String(retryAfterSeconds));
      throw new HttpException(
        {
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
          error: 'Too Many Requests',
          message: `Rate limit exceeded for ${scope}. Retry in ${retryAfterSeconds}s.`,
          scope,
          retryAfterSeconds,
          retryAfterMs: pttl,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    return true;
  }
}
