import assert from "node:assert/strict";
import test from "node:test";
import {
  claimNextDispatchOrder,
  dispatchQueueKey,
  rebuildDispatchQueue
} from "../src/dispatch-queue.mjs";

test("claim uses one Lua call with queue and five-minute lease", async () => {
  let received;
  const serviceOrderId = await claimNextDispatchOrder({
    redis: { eval: async (...args) => { received = args; return "42"; } },
    categoryId: 3,
    dispatcherId: 7
  });

  assert.equal(serviceOrderId, 42);
  assert.deepEqual(received[1], {
    keys: [dispatchQueueKey(3)],
    arguments: ["dispatch:lease:", "7", "300000"]
  });
});

test("claim returns null when there is no available order", async () => {
  const serviceOrderId = await claimNextDispatchOrder({
    redis: { eval: async () => false },
    categoryId: 3,
    dispatcherId: 7
  });

  assert.equal(serviceOrderId, null);
});

test("rebuild clears queues before loading queued PostgreSQL orders", async () => {
  const calls = [];
  const count = await rebuildDispatchQueue({
    postgres: {
      query: async (sql) => sql.includes("FROM device_category")
        ? { rows: [{ id: 1 }, { id: 2 }] }
        : { rows: [{ id: 42, device_category_id: 2, created_at: "2026-01-01T00:00:00Z" }] }
    },
    redis: {
      del: async (key) => calls.push(["del", key]),
      zAdd: async (key, entries) => calls.push(["zAdd", key, entries])
    }
  });

  assert.equal(count, 1);
  assert.deepEqual(calls, [
    ["del", dispatchQueueKey(1)],
    ["del", dispatchQueueKey(2)],
    ["zAdd", dispatchQueueKey(2), [{ score: 1767225600000, value: "42" }]]
  ]);
});
