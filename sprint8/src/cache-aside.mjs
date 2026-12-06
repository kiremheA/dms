export const CACHE_TTL_SECONDS = 60;

export function tenantSummaryKey(tenantId) {
  return `cache:tenant-event-summary:${tenantId}`;
}

export async function getTenantEventSummary({ redis, summaries, tenantId, metrics }) {
  const startedAt = performance.now();
  const key = tenantSummaryKey(tenantId);

  if (redis) {
    try {
      const cached = await redis.get(key);
      if (cached !== null) {
        return measured(metrics, startedAt, { value: JSON.parse(cached), cache: "hit" });
      }
    } catch {
      return measured(metrics, startedAt, {
        value: await readSummary(summaries, tenantId), cache: "bypass"
      });
    }
  } else {
    return measured(metrics, startedAt, {
      value: await readSummary(summaries, tenantId), cache: "bypass"
    });
  }

  const value = await readSummary(summaries, tenantId);

  try {
    await redis.set(key, JSON.stringify(value), { EX: CACHE_TTL_SECONDS });
  } catch {
    return measured(metrics, startedAt, { value, cache: "bypass" });
  }

  return measured(metrics, startedAt, { value, cache: "miss" });
}

export async function invalidateTenantEventSummary({ redis, tenantId }) {
  if (!redis) return;
  await redis.del(tenantSummaryKey(tenantId));
}

async function readSummary(summaries, tenantId) {
  const value = await summaries.findOne({ tenantId });
  if (value === null) {
    throw new Error(`Tenant summary not found: ${tenantId}`);
  }
  return value;
}

function measured(metrics, startedAt, result) {
  metrics?.record({ cache: result.cache, durationMs: performance.now() - startedAt });
  return result;
}
