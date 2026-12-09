import assert from "node:assert/strict";
import { before, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";

const baseUrl = process.env.HTTP_TEST_URL;
assert.ok(baseUrl, "Run this suite with npm run test:http");

const reportPath = "/analytics/orders/queued-by-category";
const queuePath = "/analytics/dispatch-queues/2";
const claimPath = "/dispatch/categories/2/claim";
const dispatcher = { dispatcherId: 1 };

async function request(path, { method = "GET", body, status = 200 } = {}) {
  const response = await fetch(new URL(path, baseUrl), {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(5000)
  });
  const result = await response.json();
  assert.equal(response.status, status, method + " " + path + ": " + JSON.stringify(result));
  return result;
}

function post(path, body, status) {
  return request(path, { method: "POST", body, status });
}

before(async () => {
  for (let attempt = 1; ; attempt++) {
    try {
      await request("/metrics");
      return;
    } catch (error) {
      if (attempt === 20) throw error;
      await delay(500);
    }
  }
});

test("queued order report uses the cache and records hit rate, miss rate and result time", async () => {
  const miss = await request(reportPath);
  assert.equal(miss.cache, "miss");
  assert.equal(miss.value.find(({ categoryId }) => categoryId === 2).queuedOrders, 1);
  assert.deepEqual(await request(reportPath), { value: miss.value, cache: "hit" });

  const { cache } = await request("/metrics");
  assert.equal(cache.hitRate, 0.5);
  assert.equal(cache.missRate, 0.5);
  assert.ok(Number.isFinite(cache.averageResultTimeMs) && cache.averageResultTimeMs > 0);
});

test("intake analytics counts MongoDB documents by category", async () => {
  assert.deepEqual(await request("/analytics/intakes/by-category"), [
    { categoryId: 1, intakes: 2 },
    { categoryId: 2, intakes: 1 }
  ]);
});

test("claim, diagnosis and cancellation update the queue and invalidate the report", async () => {
  assert.deepEqual(await post("/dispatch/queues/rebuild"), { queued: 1 });
  const { categoryId, categoryName, queued, leased, available } = await request(queuePath);
  assert.deepEqual({ categoryId, categoryName, queued, leased, available },
    { categoryId: 2, categoryName: "Телефон", queued: 1, leased: 0, available: 1 });

  assert.deepEqual(await post(claimPath, dispatcher), { serviceOrderId: 1, leaseSeconds: 300 });
  assert.equal((await request(queuePath)).leased, 1);

  assert.deepEqual(await post("/orders/1/start-diagnosis", dispatcher), {
    serviceOrderId: 1, status: "diagnosis", queue: "updated", cache: "invalidated"
  });
  assert.equal((await request(queuePath)).queued, 0);
  const updated = await request(reportPath);
  assert.equal(updated.cache, "miss");
  assert.equal(updated.value.find(({ categoryId }) => categoryId === 2).queuedOrders, 0);

  assert.deepEqual(await post("/orders/2/cancel", dispatcher), {
    serviceOrderId: 2, status: "cancelled", queue: "updated", cache: "invalidated"
  });
});

test("invalid inputs, missing orders and conflicting transitions return standard errors", async () => {
  for (const [path, body, status, code] of [
    [claimPath, null, 400, "validation_error"],
    ["/orders/999999/cancel", dispatcher, 404, "not_found"],
    ["/orders/3/cancel", dispatcher, 409, "conflict"]
  ]) {
    const { error } = await post(path, body, status);
    assert.equal(error.code, code);
    assert.equal(typeof error.message, "string");
    assert.ok(error.message.length > 0);
  }
});
