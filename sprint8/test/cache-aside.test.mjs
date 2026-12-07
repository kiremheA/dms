import assert from "node:assert/strict";
import test from "node:test";
import {
  getTenantEventSummary,
  invalidateTenantEventSummary,
  tenantSummaryKey
} from "../src/cache-aside.mjs";
import { createCacheMetrics } from "../src/cache-metrics.mjs";

test("cache miss serializes MongoDB summary with TTL", async () => {
  const writes = [];
  const redis = {
    get: async () => null,
    set: async (...args) => writes.push(args)
  };
  const summary = { tenantId: "tenant-001", eventCount: 4 };
  const result = await getTenantEventSummary({
    redis,
    summaries: { findOne: async () => summary },
    tenantId: "tenant-001"
  });

  assert.deepEqual(result, { value: summary, cache: "miss" });
  assert.deepEqual(writes, [[tenantSummaryKey("tenant-001"), JSON.stringify(summary), { EX: 60 }]]);
});

test("Redis failure returns the persistent MongoDB value", async () => {
  const summary = { tenantId: "tenant-001", eventCount: 4 };
  const result = await getTenantEventSummary({
    redis: { get: async () => { throw new Error("Redis unavailable"); } },
    summaries: { findOne: async () => summary },
    tenantId: "tenant-001"
  });

  assert.deepEqual(result, { value: summary, cache: "bypass" });
});

test("missing Redis connection returns the persistent MongoDB value", async () => {
  const summary = { tenantId: "tenant-001", eventCount: 4 };
  const result = await getTenantEventSummary({
    redis: null,
    summaries: { findOne: async () => summary },
    tenantId: "tenant-001"
  });

  assert.deepEqual(result, { value: summary, cache: "bypass" });
});

test("cache hit deserializes Redis value and invalidation deletes its key", async () => {
  const deleted = [];
  const redis = {
    get: async () => JSON.stringify({ tenantId: "tenant-001", eventCount: 4 }),
    del: async (key) => deleted.push(key)
  };
  const result = await getTenantEventSummary({
    redis,
    summaries: { findOne: async () => assert.fail("MongoDB must not be read on hit") },
    tenantId: "tenant-001"
  });

  assert.deepEqual(result, { value: { tenantId: "tenant-001", eventCount: 4 }, cache: "hit" });
  await invalidateTenantEventSummary({ redis, tenantId: "tenant-001" });
  assert.deepEqual(deleted, [tenantSummaryKey("tenant-001")]);
});

test("cache metrics collect hit rate, miss rate and result time", async () => {
  const metrics = createCacheMetrics();
  const summary = { tenantId: "tenant-001", eventCount: 4 };
  await getTenantEventSummary({
    redis: { get: async () => null, set: async () => {} },
    summaries: { findOne: async () => summary },
    tenantId: "tenant-001",
    metrics
  });
  await getTenantEventSummary({
    redis: { get: async () => JSON.stringify(summary) },
    summaries: { findOne: async () => assert.fail("MongoDB must not be read on hit") },
    tenantId: "tenant-001",
    metrics
  });

  const snapshot = metrics.snapshot();
  assert.equal(snapshot.hitRate, 0.5);
  assert.equal(snapshot.missRate, 0.5);
  assert.ok(snapshot.averageResultTimeMs >= 0);
});
