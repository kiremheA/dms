export function dispatchQueueKey(categoryId) {
  return `dispatch:queue:${categoryId}`;
}

export function dispatchLeaseKey(serviceOrderId) {
  return `dispatch:lease:${serviceOrderId}`;
}

const CLAIM_NEXT_ORDER = `
local orderId = redis.call('ZRANGE', KEYS[1], 0, 0)[1]
if not orderId then return false end
local leaseKey = ARGV[1] .. orderId
if not redis.call('SET', leaseKey, ARGV[2], 'NX', 'PX', ARGV[3]) then return false end
redis.call('ZREM', KEYS[1], orderId)
return orderId
`;

export async function rebuildDispatchQueue({ redis, postgres }) {
  const categories = await postgres.query("SELECT id FROM device_category ORDER BY id");
  for (const category of categories.rows) {
    await redis.del(dispatchQueueKey(category.id));
  }

  const { rows } = await postgres.query(`
    SELECT o.id, d.device_category_id, o.created_at
    FROM service_order AS o
    JOIN device AS d ON d.id = o.device_id
    WHERE o.status = 'queued'
    ORDER BY o.created_at, o.id
  `);

  for (const row of rows) {
    await redis.zAdd(dispatchQueueKey(row.device_category_id), [{
      score: new Date(row.created_at).getTime(),
      value: String(row.id)
    }]);
  }

  return rows.length;
}

export async function claimNextDispatchOrder({ redis, categoryId, dispatcherId }) {
  const serviceOrderId = await redis.eval(CLAIM_NEXT_ORDER, {
    keys: [dispatchQueueKey(categoryId)],
    arguments: ["dispatch:lease:", String(dispatcherId), "300000"]
  });

  return serviceOrderId === null || serviceOrderId === false ? null : Number(serviceOrderId);
}
