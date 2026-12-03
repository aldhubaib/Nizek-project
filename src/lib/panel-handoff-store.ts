import { getRedis } from "@/lib/redis";
import type { HandoffStore } from "@/lib/panel-handoff";

export function redisHandoffStore(): HandoffStore {
  const redis = getRedis();
  return {
    set: async (key, value, ttlSeconds) => {
      await redis.set(key, value, "EX", ttlSeconds);
    },
    take: (key) => redis.getdel(key),
  };
}
