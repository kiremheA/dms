export const CACHE_TTL_SECONDS = 60;
export const QUEUED_REPORT_KEY = "cache:orders:queued-by-category";

export async function getQueuedOrdersReport({ redis, postgres, metrics }) {
  const startedAt = performance.now();
  const result = (value, cache) => {
    metrics?.record({ cache, durationMs: performance.now() - startedAt });
    return { value, cache };
  };
  let cacheAvailable = Boolean(redis?.isReady ?? redis);
  if (cacheAvailable) {
    try {
      const cached = await redis.get(QUEUED_REPORT_KEY);
      if (cached !== null) return result(JSON.parse(cached), "hit");
    } catch { cacheAvailable = false; }
  }
  const { rows } = await postgres.query(`
    SELECT c.id AS "categoryId", c.name AS "categoryName",
           count(o.id)::int AS "queuedOrders", min(o.created_at) AS "oldestQueuedAt"
    FROM device_category AS c
    LEFT JOIN device AS d ON d.device_category_id = c.id
    LEFT JOIN service_order AS o ON o.device_id = d.id AND o.status = 'queued'
    GROUP BY c.id, c.name ORDER BY c.id
  `);
  const value = JSON.parse(JSON.stringify(rows));
  if (cacheAvailable) {
    try {
      await redis.set(QUEUED_REPORT_KEY, JSON.stringify(value), { EX: CACHE_TTL_SECONDS });
      return result(value, "miss");
    } catch {}
  }
  return result(value, "bypass");
}

export async function invalidateQueuedOrdersReport(redis) {
  if (!redis || redis.isReady === false) return false;
  try {
    await redis.del(QUEUED_REPORT_KEY);
    return true;
  } catch { return false; }
}
