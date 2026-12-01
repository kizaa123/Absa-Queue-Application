import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import Redis from 'ioredis';
import { config } from './config.js';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export let redis;
let memoryServer = null;
let redisLabel = '';

function persistedRedisDir() {
  const configured = (process.env.REDIS_DATA_DIR || '').trim();
  return configured ? path.resolve(configured) : path.join(projectRoot, '.data', 'redis');
}

async function ensurePersistDir() {
  const dir = persistedRedisDir();
  await fs.promises.mkdir(dir, { recursive: true });
  return dir;
}

const embeddedPersistArgs = (dataDir) => [
  '--dir',
  dataDir,
  '--dbfilename',
  'absa-queue.rdb',
  '--save',
  '15',
  '1',
  '--appendonly',
  'yes',
  '--appendfsync',
  'everysec',
];

export function getRedisLabel() {
  return redisLabel;
}

function quietClient(url) {
  const client = new Redis(url, {
    lazyConnect: true,
    connectTimeout: 800,
    maxRetriesPerRequest: 1,
    retryStrategy: () => null,
    enableOfflineQueue: false,
  });
  client.on('error', () => {});
  return client;
}

async function probe(url) {
  const client = quietClient(url);
  try {
    await client.connect();
    const pong = await client.ping();
    client.disconnect();
    return pong === 'PONG';
  } catch {
    try {
      client.disconnect();
    } catch {
      /* already closed */
    }
    return false;
  }
}

export async function initRedis() {
  if (redis) return redis;

  const production = process.env.NODE_ENV === 'production';
  let url = config.redisUrl;
  if (production && !url) {
    throw new Error(
      'REDIS_URL is required in production. On Render, create a Redis instance and link REDIS_URL to this web service.',
    );
  }
  if (url) {
    if (!(await probe(url))) {
      throw new Error(`Redis is not reachable at ${url}. Start Redis, or clear REDIS_URL to use the built-in server.`);
    }
    redisLabel = url;
  } else {
    const local = 'redis://127.0.0.1:6379';
    if (await probe(local)) {
      url = local;
      redisLabel = `${local} (already running)`;
    } else {
      const dataDir = await ensurePersistDir();
      let RedisMemoryServer;
      try {
        ({ RedisMemoryServer } = await import('redis-memory-server'));
      } catch {
        throw new Error(
          'Embedded Redis is not installed. Set REDIS_URL, or run npm install --prefix server (with devDependencies) for local use.',
        );
      }
      memoryServer = new RedisMemoryServer({
        instance: {
          port: 6379,
          ip: '127.0.0.1',
          args: embeddedPersistArgs(dataDir),
        },
      });
      const host = await memoryServer.getHost();
      const port = await memoryServer.getPort();
      url = `redis://${host}:${port}`;
      redisLabel = `${url} (embedded Redis, data in ${dataDir})`;
    }
  }

  const tls = url.startsWith('rediss://') ? {} : undefined;
  redis = new Redis(url, { maxRetriesPerRequest: 3, tls });
  redis.on('error', (error) => {
    console.error('Redis error:', error.message);
  });
  await redis.ping();
  registerScripts(redis);
  return redis;
}

/** Multi-field hash write (Redis 3 on Windows lacks variadic HSET). */
export async function hsetAll(key, fields) {
  if (!fields) return;
  const map = typeof fields === 'object' && !Array.isArray(fields) ? fields : {};
  const entries = Object.entries(map);
  if (!entries.length) return;
  await redis.hmset(key, Object.fromEntries(entries));
}

/**
 * Redis LIST = queue. Head (index 0) = next customer; tail = most recent join.
 * These Lua scripts keep enqueue/dequeue atomic (safe if two tellers click at once).
 */
function registerScripts(client) {
  // ENQUEUE: ARGV[1] = ticket id. LLEN = people already in line; RPUSH = join at back.
  client.defineCommand('enqueueTicket', {
    numberOfKeys: 1,
    lua: `
      local ahead = redis.call('LLEN', KEYS[1])
      redis.call('RPUSH', KEYS[1], ARGV[1])
      return ahead
    `,
  });

  // DEQUEUE (FIFO): LPOP head of KEYS[2] only when KEYS[1] counter has no current customer.
  client.defineCommand('takeNext', {
    numberOfKeys: 2,
    lua: `
      local current = redis.call('HGET', KEYS[1], 'currentTicketId')
      if current and current ~= '' then
        return 'BUSY'
      end
      local id = redis.call('LPOP', KEYS[2])
      if not id then
        return 'EMPTY'
      end
      redis.call('HSET', KEYS[1], 'currentTicketId', id)
      redis.call('SADD', 'absa:serving', id)
      return id
    `,
  });
}

export async function stopRedis() {
  if (redis) {
    redis.disconnect();
    redis = null;
  }
  if (memoryServer) {
    await memoryServer.stop();
    memoryServer = null;
  }
}
