import http from "node:http";
import { pathToFileURL } from "node:url";
import { MongoClient } from "mongodb";
import pg from "pg";
import { getTenantEventSummary } from "./cache-aside.mjs";
import { createCacheMetrics } from "./cache-metrics.mjs";
import {
  claimNextDispatchOrder,
  dispatchQueueKey,
  rebuildDispatchQueue
} from "./dispatch-queue.mjs";
import { closeRedis, connectRedis } from "./redis-client.mjs";

const statuses = new Set([
  "queued", "diagnosis", "awaiting_approval", "in_repair", "awaiting_part",
  "ready_for_pickup", "issued", "cancelled"
]);

export function createHttpServer({ postgres, summaries, redis, metrics = createCacheMetrics() }) {
  return http.createServer(async (request, response) => {
    try {
      const result = await route({ request, postgres, summaries, redis, metrics });
      send(response, result.status ?? 200, result.body);
    } catch (error) {
      sendError(response, error);
    }
  });
}

async function route({ request, postgres, summaries, redis, metrics }) {
  const url = new URL(request.url, "http://localhost");
  const tenant = match(url.pathname, /^\/analytics\/tenant-summaries\/([^/]+)$/);
  if (request.method === "GET" && tenant) {
    const result = await getTenantEventSummary({
      redis,
      summaries,
      tenantId: decodeURIComponent(tenant[1]),
      metrics
    });
    return { body: result };
  }

  if (request.method === "GET" && url.pathname === "/metrics") {
    return { body: { cache: metrics.snapshot() } };
  }

  const queue = match(url.pathname, /^\/analytics\/dispatch-queues\/([^/]+)$/);
  if (request.method === "GET" && queue) {
    requireRedis(redis);
    const categoryId = positiveInteger(Number(queue[1]), "categoryId");
    return { body: await redis.zRangeWithScores(dispatchQueueKey(categoryId), 0, -1) };
  }

  if (request.method === "GET" && url.pathname === "/analytics/orders/queued-by-category") {
    const { rows } = await postgres.query(`
      SELECT d.device_category_id AS "categoryId", count(*)::int AS "queuedOrders"
      FROM service_order AS o JOIN device AS d ON d.id = o.device_id
      WHERE o.status = 'queued'
      GROUP BY d.device_category_id ORDER BY d.device_category_id
    `);
    return { body: rows };
  }

  if (request.method === "POST" && url.pathname === "/dispatch/queues/rebuild") {
    requireRedis(redis);
    return { status: 201, body: { queued: await rebuildDispatchQueue({ redis, postgres }) } };
  }

  const claim = match(url.pathname, /^\/dispatch\/categories\/([^/]+)\/claim$/);
  if (request.method === "POST" && claim) {
    requireRedis(redis);
    const body = await readJson(request);
    const dispatcherId = positiveInteger(body.dispatcherId, "dispatcherId");
    const serviceOrderId = await claimNextDispatchOrder({
      redis,
      categoryId: positiveInteger(Number(claim[1]), "categoryId"),
      dispatcherId
    });
    return { body: { serviceOrderId } };
  }

  const statusChange = match(url.pathname, /^\/orders\/([^/]+)\/status$/);
  if (request.method === "POST" && statusChange) {
    const body = await readJson(request);
    if (!statuses.has(body.status)) throw badRequest("status has an unsupported value");
    const changedBy = positiveInteger(body.changedBy, "changedBy");
    return { body: await changeOrderStatus({
      postgres,
      redis,
      serviceOrderId: positiveInteger(Number(statusChange[1]), "serviceOrderId"),
      status: body.status,
      changedBy
    }) };
  }

  throw { status: 404, code: "not_found", message: "Endpoint not found" };
}

async function changeOrderStatus({ postgres, redis, serviceOrderId, status, changedBy }) {
  const client = await postgres.connect();
  let categoryId;
  let createdAt;
  try {
    await client.query("BEGIN");
    const current = await client.query(`
      SELECT d.device_category_id, o.created_at
      FROM service_order AS o JOIN device AS d ON d.id = o.device_id
      WHERE o.id = $1 FOR UPDATE
    `, [serviceOrderId]);
    if (current.rowCount === 0) throw { status: 404, code: "not_found", message: "Service order not found" };
    categoryId = current.rows[0].device_category_id;
    createdAt = current.rows[0].created_at;
    await client.query("UPDATE service_order SET status = $2 WHERE id = $1", [serviceOrderId, status]);
    await client.query(
      "INSERT INTO order_status_history(service_order_id, status, changed_by) VALUES($1, $2, $3)",
      [serviceOrderId, status, changedBy]
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }

  if (!redis) return { serviceOrderId, status, queue: "requires_rebuild" };
  try {
    if (status === "queued") {
      await redis.zAdd(dispatchQueueKey(categoryId), [{
        score: new Date(createdAt).getTime(),
        value: String(serviceOrderId)
      }]);
    } else {
      await redis.zRem(dispatchQueueKey(categoryId), String(serviceOrderId));
    }
    return { serviceOrderId, status, queue: "updated" };
  } catch {
    return { serviceOrderId, status, queue: "requires_rebuild" };
  }
}

function match(pathname, pattern) {
  return pathname.match(pattern);
}

function requireRedis(redis) {
  if (!redis) throw { status: 503, code: "redis_unavailable", message: "Redis is unavailable" };
}

function positiveInteger(value, name) {
  if (!Number.isInteger(value) || value <= 0) throw badRequest(`${name} must be a positive integer`);
  return value;
}

function badRequest(message) {
  return { status: 400, code: "validation_error", message };
}

function readJson(request) {
  return new Promise((resolve, reject) => {
    let raw = "";
    request.on("data", (chunk) => { raw += chunk; });
    request.on("end", () => {
      try { resolve(raw ? JSON.parse(raw) : {}); }
      catch { reject(badRequest("Request body must be valid JSON")); }
    });
    request.on("error", reject);
  });
}

function send(response, status, body) {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(body));
}

function sendError(response, error) {
  if (error?.message?.startsWith("Tenant summary not found:")) {
    send(response, 404, { error: { code: "not_found", message: "Tenant summary not found" } });
    return;
  }
  if (error?.status) {
    send(response, error.status, { error: { code: error.code, message: error.message } });
    return;
  }
  send(response, 503, { error: { code: "dependency_unavailable", message: "Required storage is unavailable" } });
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const postgres = new pg.Pool({ connectionString: required("PG_CONNECTION_STRING") });
  const mongo = new MongoClient(required("MONGO_URI"));
  await mongo.connect();
  const redis = await connectRedis(required("REDIS_URL"));
  const server = createHttpServer({
    postgres,
    summaries: mongo.db(required("MONGO_APP_DATABASE")).collection("tenant_event_summary"),
    redis
  });
  server.listen(Number(process.env.HTTP_PORT ?? 8080));
  process.on("SIGTERM", async () => {
    server.close();
    await Promise.all([closeRedis(redis), mongo.close(), postgres.end()]);
  });
}

function required(name) {
  if (!process.env[name]) throw new Error(`${name} is required`);
  return process.env[name];
}
