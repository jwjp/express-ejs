import { redis } from '#utils/redis';

const MAX_ENTRIES = 500;

const createMemoryStore = () => {
  const values = new Map();
  const versions = new Map();
  return {
    async version(group) {
      return versions.get(group) || 0;
    },
    async bump(group) {
      versions.set(group, (versions.get(group) || 0) + 1);
    },
    async get(key) {
      const hit = values.get(key);
      return hit && hit.expiresAt > Date.now() ? hit.value : null;
    },
    async set(key, value, seconds) {
      values.delete(key);
      values.set(key, { value, expiresAt: Date.now() + seconds * 1000 });
      // The oldest entry comes first in a Map.
      if (values.size > MAX_ENTRIES) {
        values.delete(values.keys().next().value);
      }
    }
  };
};

const createRedisStore = () => ({
  version: async (group) => (await redis().get(`cache:${group}:version`)) || 0,
  bump: (group) => redis().incr(`cache:${group}:version`),
  get: (key) => redis().get(`cache:${key}`),
  set: (key, value, seconds) => redis().set(`cache:${key}`, value, { EX: seconds })
});

/**
 * A cache for groups of results, such as every page of the post list.
 *
 * The version of the group is part of each key. Forgetting a group raises its
 * version, so a slow query that started before a write cannot bring an old
 * result back.
 */
const createCache = (store, seconds = 30) => ({
  async remember(group, name, load) {
    if (!store) {
      return load();
    }
    const key = `${group}:${await store.version(group)}:${name}`;
    const cached = await store.get(key);
    if (cached !== null) {
      return JSON.parse(cached);
    }
    const value = await load();
    await store.set(key, JSON.stringify(value), seconds);
    return value;
  },
  async forget(group) {
    await store?.bump(group);
  }
});

const ttlSeconds = () => {
  const seconds = Number.parseInt(process.env.CACHE_TTL_SECONDS || '30', 10);
  return seconds > 0 ? seconds : 30;
};

const stores = {
  none: () => null,
  memory: createMemoryStore,
  redis: createRedisStore
};

let shared = null;

const cache = () => {
  if (!shared) {
    const kind = process.env.CACHE_STORE || 'none';
    if (!Object.hasOwn(stores, kind)) {
      throw new Error(`Unknown CACHE_STORE: ${kind}. Use none, memory, or redis.`);
    }
    shared = createCache(stores[kind](), ttlSeconds());
  }
  return shared;
};

export { cache, createCache, createMemoryStore, createRedisStore };
