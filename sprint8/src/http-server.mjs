import http from "node:http";
import { pathToFileURL } from "node:url";
import { MongoClient } from "mongodb";
import pg from "pg";
import { getQueuedOrdersReport, invalidateQueuedOrdersReport } from "./cache-aside.mjs";
import { createCacheMetrics } from "./cache-metrics.mjs";
import {
  claimNextDispatchOrder, dispatchQueueKey, dispatchLeaseKey, rebuildDispatchQueue
} from "./dispatch-queue.mjs";
import { closeRedis, connectRedis } from "./redis-client.mjs";
import { initializeParameters } from "../mongo/init-service-parameters.mjs";

export function createHttpServer({ postgres, database, redis, metrics = createCacheMetrics() }) {
  return http.createServer(async (request, response) => {
    try {
      const result = await route({ request, postgres, database, redis, metrics });
      send(response, result.status ?? 200, result.body);
    } catch (error) {
      const status = error.status ?? (error.code === "23503" ? 400 : 503);
      const code = error.status ? error.code : status === 400 ? "validation_error" : "dependency_unavailable";
      send(response, status, { error: { code, message: error.status ? error.message :
        status === 400 ? "Referenced object does not exist" : "Required storage is unavailable" } });
    }
  });
}

async function route({ request, postgres, database, redis, metrics }) {
  const path = new URL(request.url, "http://localhost").pathname;
  // Возвращает доли попаданий и промахов кэша и среднее время получения отчёта.
  if (request.method === "GET" && path === "/metrics") {
    return { body: { cache: metrics.snapshot() } };
  }
  // Возвращает кэшируемый отчёт об ожидающих заявках по категориям.
  if (request.method === "GET" && path === "/analytics/orders/queued-by-category") {
    return { body: await getQueuedOrdersReport({ redis, postgres, metrics }) };
  }
  // Считает приёмки по категориям техники в MongoDB.
  if (request.method === "GET" && path === "/analytics/intakes/by-category") {
    const report = await database.collection("order_intake_parameters").aggregate([
      { $lookup: { from: "device_parameters", localField: "device_profile_id", foreignField: "_id", as: "device" } },
      { $unwind: "$device" },
      { $group: { _id: "$device.category_id", intakes: { $sum: 1 } } },
      { $project: { _id: 0, categoryId: "$_id", intakes: 1 } },
      { $sort: { categoryId: 1 } }
    ]).toArray();
    return { body: report };
  }
  // Показывает, сколько заявок категории в очереди, занято и доступно.
  const queue = path.match(/^\/analytics\/dispatch-queues\/([^/]+)$/);
  if (request.method === "GET" && queue) {
    requireRedis(redis);
    const categoryId = positiveInteger(Number(queue[1]), "categoryId");
    const category = await postgres.query("SELECT id, name FROM device_category WHERE id = $1", [categoryId]);
    if (!category.rowCount) throw problem(404, "not_found", "Category not found");
    const orders = await redis.zRangeWithScores(dispatchQueueKey(categoryId), 0, -1);
    let leased = 0;
    for (const order of orders) if (await redis.get(dispatchLeaseKey(order.value))) leased += 1;
    return { body: { categoryId, categoryName: category.rows[0].name,
      queued: orders.length, leased, available: orders.length - leased } };
  }
  // Пересобирает очереди в Redis по ожидающим заявкам из PostgreSQL.
  if (request.method === "POST" && path === "/dispatch/queues/rebuild") {
    requireRedis(redis);
    return { body: { queued: await rebuildDispatchQueue({ redis, postgres }) } };
  }
  // Закрепляет следующую свободную заявку категории за диспетчером на пять минут.
  const claim = path.match(/^\/dispatch\/categories\/([^/]+)\/claim$/);
  if (request.method === "POST" && claim) {
    requireRedis(redis);
    const { dispatcherId } = await readDispatcher(request);
    await requireDispatcher(postgres, dispatcherId);
    const categoryId = positiveInteger(Number(claim[1]), "categoryId");
    const category = await postgres.query("SELECT id FROM device_category WHERE id = $1", [categoryId]);
    if (!category.rowCount) throw problem(404, "not_found", "Category not found");
    // Ignore stale queue entries left by a failed Redis update after a PostgreSQL commit.
    while (true) {
      const serviceOrderId = await claimNextDispatchOrder({ redis, categoryId, dispatcherId });
      if (serviceOrderId === null) return { body: { serviceOrderId: null } };
      const current = await postgres.query(`
        SELECT o.id FROM service_order AS o JOIN device AS d ON d.id = o.device_id
        WHERE o.id = $1 AND o.status = 'queued' AND d.device_category_id = $2
      `, [serviceOrderId, categoryId]);
      if (current.rowCount) return { body: { serviceOrderId, leaseSeconds: 300 } };
      await redis.multi().zRem(dispatchQueueKey(categoryId), String(serviceOrderId))
        .del(dispatchLeaseKey(serviceOrderId)).exec();
    }
  }
  // POST /orders/{serviceOrderId}/start-diagnosis — переводит взятую заявку в диагностику.
  // POST /orders/{serviceOrderId}/cancel — отменяет незакрытую заявку.
  const action = path.match(/^\/orders\/([^/]+)\/(start-diagnosis|cancel)$/);
  if (request.method === "POST" && action) {
    const serviceOrderId = positiveInteger(Number(action[1]), "serviceOrderId");
    const { dispatcherId } = await readDispatcher(request);
    const status = action[2] === "start-diagnosis" ? "diagnosis" : "cancelled";
    const client = await postgres.connect();
    let categoryId;
    try {
      await client.query("BEGIN");
      await requireDispatcher(client, dispatcherId);
      const current = await client.query(`
        SELECT o.status, d.device_category_id FROM service_order AS o
        JOIN device AS d ON d.id = o.device_id WHERE o.id = $1 FOR UPDATE OF o
      `, [serviceOrderId]);
      if (!current.rowCount) throw problem(404, "not_found", "Service order not found");
      categoryId = current.rows[0].device_category_id;
      if (status === "diagnosis") {
        if (current.rows[0].status !== "queued") throw problem(409, "conflict", "Only a queued order can start diagnosis");
        requireRedis(redis);
        if (await redis.get(dispatchLeaseKey(serviceOrderId)) !== String(dispatcherId)) {
          throw problem(409, "conflict", "Claim this order before starting diagnosis");
        }
      } else if (["issued", "cancelled"].includes(current.rows[0].status)) {
        throw problem(409, "conflict", "A closed order cannot be cancelled");
      }
      await client.query("UPDATE service_order SET status = $2 WHERE id = $1", [serviceOrderId, status]);
      if (status === "cancelled") {
        await client.query("UPDATE master_assignment SET ended_at = now() WHERE service_order_id = $1 AND ended_at IS NULL", [serviceOrderId]);
      }
      await client.query(`INSERT INTO order_status_history(service_order_id, status, changed_by)
        VALUES($1, $2, $3)`, [serviceOrderId, status, dispatcherId]);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally { client.release(); }
    const invalidated = await invalidateQueuedOrdersReport(redis);
    let queueState = "requires_rebuild";
    if (redis && redis.isReady !== false) {
      try {
        await redis.multi().zRem(dispatchQueueKey(categoryId), String(serviceOrderId))
          .del(dispatchLeaseKey(serviceOrderId)).exec();
        queueState = "updated";
      } catch { /* The committed order is authoritative; rebuild restores the queue. */ }
    }
    return { body: { serviceOrderId, status, queue: queueState,
      cache: invalidated ? "invalidated" : "expires_within_60_seconds" } };
  }
  throw problem(404, "not_found", "Endpoint not found");
}

function problem(status, code, message) { return { status, code, message }; }

function positiveInteger(value, name) {
  if (!Number.isSafeInteger(value) || value <= 0) throw problem(400, "validation_error", `${name} must be a positive integer`);
  return value;
}

function requireRedis(redis) {
  if (!redis || redis.isReady === false) throw problem(503, "redis_unavailable", "Redis is unavailable");
}

async function requireDispatcher(postgres, dispatcherId) {
  const staff = await postgres.query("SELECT id FROM staff WHERE id = $1 AND role = 'dispatcher'", [dispatcherId]);
  if (!staff.rowCount) throw problem(400, "validation_error", "dispatcherId must identify an existing dispatcher");
}

async function readDispatcher(request) {
  if (!(request.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) {
    throw problem(400, "validation_error", "Content-Type must be application/json");
  }
  let raw = "";
  for await (const chunk of request) {
    raw += chunk;
    if (Buffer.byteLength(raw) > 16384) throw problem(400, "validation_error", "Request body is too large");
  }
  let body;
  try { body = JSON.parse(raw); } catch { throw problem(400, "validation_error", "Request body must be valid JSON"); }
  if (body === null || Array.isArray(body) || typeof body !== "object" ||
      Object.keys(body).some((key) => key !== "dispatcherId")) {
    throw problem(400, "validation_error", "Expected an object containing dispatcherId");
  }
  return { dispatcherId: positiveInteger(body.dispatcherId, "dispatcherId") };
}

function send(response, status, body) {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(body));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const postgres = new pg.Pool({ connectionString: required("PG_CONNECTION_STRING"), connectionTimeoutMillis: 2000,
    query_timeout: 5000 });
  // Idle connections can break during a PostgreSQL restart; the next request reconnects.
  postgres.on("error", () => {});
  const mongo = new MongoClient(required("MONGO_URI"), { serverSelectionTimeoutMS: 2000 });
  await mongo.connect();
  const database = mongo.db(required("MONGO_APP_DATABASE"));
  await initializeParameters({ postgres, database });
  const redis = await connectRedis(required("REDIS_URL"));
  const server = createHttpServer({ postgres, database, redis });
  server.listen(Number(process.env.HTTP_PORT ?? 8080));
  process.on("SIGTERM", () => {
    server.close(async () => {
      await Promise.all([closeRedis(redis), mongo.close(), postgres.end()]);
    });
  });
}

function required(name) {
  if (!process.env[name]) throw new Error(`${name} is required`);
  return process.env[name];
}
