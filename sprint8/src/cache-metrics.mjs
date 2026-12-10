export function createCacheMetrics() {
  let hits = 0;
  let misses = 0;
  let resultCount = 0;
  let totalResultTimeMs = 0;

  return {
    record({ cache, durationMs }) {
      if (cache === "hit") hits += 1;
      if (cache === "miss") misses += 1;
      resultCount += 1;
      totalResultTimeMs += durationMs;
    },
    snapshot() {
      const cacheRequests = hits + misses;
      return {
        hitRate: cacheRequests === 0 ? 0 : hits / cacheRequests,
        missRate: cacheRequests === 0 ? 0 : misses / cacheRequests,
        averageResultTimeMs: resultCount === 0 ? 0 : totalResultTimeMs / resultCount
      };
    }
  };
}
