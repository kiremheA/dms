import assert from "node:assert/strict";
import test from "node:test";
import { claimNextDispatchOrder, rebuildDispatchQueue } from "../src/dispatch-queue.mjs";

test("claim executes a Lua operation with a five-minute lease", async () => {
  let invocation;
  assert.equal(await claimNextDispatchOrder({ categoryId: 2, dispatcherId: 1,
    redis: { eval: async (...args) => { invocation = args; return "42"; } } }), 42);
  assert.deepEqual(invocation[1], { keys: ["dispatch:queue:2"],
    arguments: ["dispatch:lease:", "1", "300000"] });
});

test("an exhausted queue returns null", async () => {
  assert.equal(await claimNextDispatchOrder({ categoryId: 2, dispatcherId: 1,
    redis: { eval: async () => null } }), null);
});

test("rebuild uses one Redis transaction per category and does not delete leases", async () => {
  const calls = [];
  const redis = { multi: () => {
    const tx = {
      del: (key) => { calls.push(["del", key]); return tx; },
      zAdd: (key, entries) => { calls.push(["zAdd", key, entries]); return tx; },
      exec: async () => { calls.push(["exec"]); }
    };
    return tx;
  } };
  const count = await rebuildDispatchQueue({ redis, postgres: { query: async (sql) => ({ rows:
    sql.includes("FROM device_category") ? [{ id: 2 }, { id: 3 }] :
      [{ id: 42, device_category_id: 2, created_at: "2026-01-01T00:00:00Z" }]
  }) } });
  assert.equal(count, 1);
  assert.deepEqual(calls, [["del", "dispatch:queue:2"], ["zAdd", "dispatch:queue:2",
    [{ score: 1767225600000, value: "42" }]], ["exec"], ["del", "dispatch:queue:3"], ["exec"]]);
});
