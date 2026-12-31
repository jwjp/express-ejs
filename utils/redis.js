import { createClient } from 'redis';
import { logger } from '#utils/logger';

let client = null;

// One connection for sessions and the cache. Commands wait until it is ready.
const redis = () => {
  if (!client) {
    client = createClient({ url: process.env.REDIS_URL || 'redis://127.0.0.1:6379' });
    client.on('error', (error) => logger.error(`Redis error: ${error.message}`));
    client.connect().catch((error) => logger.error(`Redis connection failed: ${error.message}`));
  }
  return client;
};

const closeRedis = async () => {
  const current = client;
  client = null;
  if (current?.isReady) {
    await current.close();
  } else {
    current?.destroy();
  }
};

export { closeRedis, redis };
