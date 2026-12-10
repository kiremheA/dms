import assert from "node:assert/strict";
import test from "node:test";
import { getQueuedOrdersReport, invalidateQueuedOrdersReport, QUEUED_REPORT_KEY } from "../src/cache-aside.mjs";

const rows = [{ categoryId: 2, queuedOrders: 1, oldestQueuedAt: new Date("2026-01-01Z") }];
const value = JSON.parse(JSON.stringify(rows));

test("miss reads the project report and caches JSON for 60 seconds", async () => {
  let write;
  const result = await getQueuedOrdersReport({
    redis: { get: async () => null, set: async (...args) => { write = args; } },
    postgres: { query: async () => ({ rows }) }
  });
  assert.deepEqual(result, { value, cache: "miss" });
  assert.deepEqual(write, [QUEUED_REPORT_KEY, JSON.stringify(value), { EX: 60 }]);
});

test("hit returns the same serialized representation without a PostgreSQL query", async () => {
  assert.deepEqual(await getQueuedOrdersReport({
    redis: { get: async () => JSON.stringify(value) },
    postgres: { query: async () => assert.fail("PostgreSQL was queried on hit") }
  }), { value, cache: "hit" });
});

test("read failure, write failure, malformed cache and missing Redis fall back to PostgreSQL", async () => {
  for (const redis of [null, { isReady: false },
    { get: async () => { throw Error("offline"); } },
    { get: async () => "not JSON" },
    { get: async () => null, set: async () => { throw Error("offline"); } }]) {
    assert.deepEqual(await getQueuedOrdersReport({ redis, postgres: { query: async () => ({ rows }) } }),
      { value, cache: "bypass" });
  }
});

test("invalidation deletes the report key and tolerates a failed Redis connection", async () => {
  let deleted;
  assert.equal(await invalidateQueuedOrdersReport({ del: async (key) => { deleted = key; } }), true);
  assert.equal(deleted, QUEUED_REPORT_KEY);
  assert.equal(await invalidateQueuedOrdersReport(null), false);
  assert.equal(await invalidateQueuedOrdersReport({ del: async () => { throw Error("offline"); } }), false);
});
