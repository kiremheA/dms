import { createClient } from "redis";

export async function connectRedis(url) {
  let connected = false;
  const redis = createClient({
    url,
    disableOfflineQueue: true,
    socket: { connectTimeout: 1000, reconnectStrategy: () => connected ? 250 : false }
  });
  redis.on("error", () => {});

  try {
    await redis.connect();
    connected = true;
    return redis;
  } catch {
    if (redis.isOpen) redis.disconnect();
    return null;
  }
}

export async function closeRedis(redis) {
  if (!redis?.isOpen) return;
  try {
    await redis.quit();
  } catch {
    redis.disconnect();
  }
}
