/**
 * Reproducible two-proxy socket-level TRUST_PROXY=2 check.
 * Runs exclusively against QA_REDIS_DB (default 15) using an owner-safe Redis
 * lock acquired before starting any API child processes.
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import path from 'node:path';
import dotenv from 'dotenv';
import IORedis from 'ioredis';

dotenv.config({ path: path.resolve(process.cwd(), 'apps/api/.env') });

const API_ENTRY = path.resolve(process.cwd(), 'apps/api/dist/main.js');
const PROXY1_PORT = Number(process.env.QA_PROXY1_PORT || 3021);
const PROXY2_PORT = Number(process.env.QA_PROXY2_PORT || 3022);
const API_PORTS = [3011, 3012];
const QA_REDIS_DB = Number(process.env.QA_REDIS_DB || 15);

const RELEASE_LOCK_LUA = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
`;

function buildIsolatedRedisUrl(baseUrl, db) {
  const parsed = new URL(baseUrl);
  parsed.pathname = `/${db}`;
  return parsed.toString();
}

const QA_REDIS_URL = buildIsolatedRedisUrl(
  process.env.REDIS_URL || 'redis://localhost:6381',
  QA_REDIS_DB,
);

function startApi(port) {
  return spawn('node', [API_ENTRY], {
    env: {
      ...process.env,
      API_PORT: String(port),
      REDIS_URL: QA_REDIS_URL,
      TRUST_PROXY: '2',
      RATE_LIMIT_AUTH_MAX: '2',
      RATE_LIMIT_AUTH_WINDOW_MS: '2000',
    },
    stdio: 'pipe',
  });
}

async function waitHealth(port) {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/health`);
      if (r.ok) return;
    } catch {
      // Wait for boot
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`API on ${port} failed to start`);
}

function normalizeRemoteIp(remoteAddress) {
  if (!remoteAddress) return 'unknown';
  return remoteAddress.startsWith('::ffff:')
    ? remoteAddress.slice('::ffff:'.length)
    : remoteAddress;
}

function requestViaProxyChain({ host, family, localAddress, spoofedXff }) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify({
      email: 'proxy-2hop-check@example.com',
      password: 'Password123!',
    });
    const req = http.request(
      {
        hostname: host,
        port: PROXY1_PORT,
        family,
        localAddress,
        path: '/auth/login',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload),
          'X-Forwarded-For': spoofedXff,
        },
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      },
    );
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

const redis = new IORedis(QA_REDIS_URL);
let p1 = null;
let p2 = null;
let proxy1Server = null;
let proxy2Server = null;
let rr = 0;
const routedPorts = [];
const observedProxy1Ips = [];
const observedProxy2Ips = [];
const forwardedHeadersAtApi = [];
const expectedRunKeys = ['ratelimit:auth:ip:127.0.0.1', 'ratelimit:auth:ip:::1'];
const lockKey = 'qa:trust-proxy-check:lock';
const lockToken = `${process.pid}-${Date.now()}`;
let lockAcquired = false;

try {
  const lockOk = await redis.set(lockKey, lockToken, 'PX', 60_000, 'NX');
  if (lockOk !== 'OK') {
    throw new Error(
      `Another trust-proxy check run is already active on Redis DB ${QA_REDIS_DB} (${lockKey} is held).`,
    );
  }
  lockAcquired = true;

  p1 = startApi(API_PORTS[0]);
  p2 = startApi(API_PORTS[1]);
  await Promise.all(API_PORTS.map((port) => waitHealth(port)));
  await redis.del(...expectedRunKeys);

  // Proxy 2 (inner hop) -> appends Proxy 1's socket address and round-robins to API instances
  proxy2Server = http.createServer((req, res) => {
    const targetPort = API_PORTS[rr % API_PORTS.length];
    rr += 1;
    routedPorts.push(targetPort);

    const hopIp = normalizeRemoteIp(req.socket.remoteAddress);
    observedProxy2Ips.push(hopIp);
    const prevXff = req.headers['x-forwarded-for'];
    const nextXff = prevXff ? `${prevXff}, ${hopIp}` : hopIp;
    forwardedHeadersAtApi.push(nextXff);

    const headers = { ...req.headers, 'x-forwarded-for': nextXff };
    delete headers.host;

    const proxyReq = http.request(
      { hostname: '127.0.0.1', port: targetPort, path: req.url, method: req.method, headers },
      (proxyRes) => {
        res.writeHead(proxyRes.statusCode || 500, proxyRes.headers);
        proxyRes.pipe(res);
      },
    );
    proxyReq.on('error', (err) => {
      res.writeHead(502);
      res.end(String(err));
    });
    req.pipe(proxyReq);
  });

  // Proxy 1 (outer edge hop) -> appends Client's socket address and forwards to Proxy 2
  proxy1Server = http.createServer((req, res) => {
    const clientIp = normalizeRemoteIp(req.socket.remoteAddress);
    observedProxy1Ips.push(clientIp);
    const callerXff = req.headers['x-forwarded-for'];
    const nextXff = callerXff ? `${callerXff}, ${clientIp}` : clientIp;

    const headers = { ...req.headers, 'x-forwarded-for': nextXff };
    delete headers.host;

    const proxyReq = http.request(
      { hostname: '127.0.0.1', port: PROXY2_PORT, path: req.url, method: req.method, headers },
      (proxyRes) => {
        res.writeHead(proxyRes.statusCode || 500, proxyRes.headers);
        proxyRes.pipe(res);
      },
    );
    proxyReq.on('error', (err) => {
      res.writeHead(502);
      res.end(String(err));
    });
    req.pipe(proxyReq);
  });

  await new Promise((resolve) => proxy2Server.listen(PROXY2_PORT, '127.0.0.1', resolve));
  await new Promise((resolve) => proxy1Server.listen(PROXY1_PORT, '::', resolve));

  // Client A (IPv4 socket 127.0.0.1) with 3 different spoofed X-Forwarded-For values across 3011 -> 3012 -> 3011
  const a1 = await requestViaProxyChain({ host: '127.0.0.1', family: 4, localAddress: '127.0.0.1', spoofedXff: '1.1.1.1' });
  const a2 = await requestViaProxyChain({ host: '127.0.0.1', family: 4, localAddress: '127.0.0.1', spoofedXff: '2.2.2.2' });
  const a3 = await requestViaProxyChain({ host: '127.0.0.1', family: 4, localAddress: '127.0.0.1', spoofedXff: '3.3.3.3' });

  // Client B (IPv6 socket ::1) with spoofed 1.1.1.1 while Client A is 429-limited
  const b1 = await requestViaProxyChain({ host: '::1', family: 6, localAddress: '::1', spoofedXff: '1.1.1.1' });

  assert.equal(a1.status, 401);
  assert.equal(a1.headers['x-ratelimit-remaining'], '1');
  assert.equal(a2.status, 401);
  assert.equal(a2.headers['x-ratelimit-remaining'], '0');
  assert.equal(a3.status, 429);
  assert.ok(Number(a3.headers['retry-after']) >= 1);
  assert.equal(b1.status, 401);
  assert.equal(b1.headers['x-ratelimit-remaining'], '1');

  const activeKeys = (await redis.keys('ratelimit:*')).sort();
  assert.deepEqual(activeKeys, [...expectedRunKeys].sort());

  console.log(
    JSON.stringify({
      ok: true,
      redisDb: QA_REDIS_DB,
      routedPorts,
      observedProxy1Ips,
      observedProxy2Ips,
      forwardedHeadersAtApi,
      clientA: {
        s1: a1.status,
        rem1: a1.headers['x-ratelimit-remaining'],
        s2: a2.status,
        rem2: a2.headers['x-ratelimit-remaining'],
        s3: a3.status,
        retryAfter3: a3.headers['retry-after'],
      },
      clientB: {
        s1: b1.status,
        rem1: b1.headers['x-ratelimit-remaining'],
      },
      activeKeys,
    }),
  );
} finally {
  proxy1Server?.close();
  proxy2Server?.close();
  p1?.kill();
  p2?.kill();
  try {
    let deletedKeys = 0;
    let lockReleased = false;
    if (lockAcquired) {
      deletedKeys = await redis.del(...expectedRunKeys);
      const released = await redis.eval(RELEASE_LOCK_LUA, 1, lockKey, lockToken);
      lockReleased = Number(released) === 1;
    }
    console.log(
      JSON.stringify({
        cleanup: {
          redisDb: QA_REDIS_DB,
          lockAcquired,
          deletedKeys,
          targetedKeys: lockAcquired ? expectedRunKeys : [],
          lockReleased,
        },
      }),
    );
  } catch (cleanupErr) {
    console.error('QA proxy-2 cleanup warning:', cleanupErr);
  } finally {
    await redis.quit();
  }
}
