export function dispatchQueueKey(categoryId) {
  return `dispatch:queue:${categoryId}`;
}

export function dispatchLeaseKey(serviceOrderId) {
  return `dispatch:lease:${serviceOrderId}`;
}

const CLAIM_NEXT_ORDER = `
local orders = redis.call('ZRANGE', KEYS[1], 0, -1)
for _, orderId in ipairs(orders) do
  if redis.call('SET', ARGV[1] .. orderId, ARGV[2], 'NX', 'PX', ARGV[3]) then
    return orderId
  end
end
return false
`;

export async function rebuildDispatchQueue({ redis, postgres }) {
  const { rows } = await postgres.query(`
    SELECT o.id, d.device_category_id, o.created_at
    FROM service_order AS o JOIN device AS d ON d.id = o.device_id
    WHERE o.status = 'queued' ORDER BY o.created_at, o.id
  `);
  const categories = await postgres.query("SELECT id FROM device_category ORDER BY id");
  for (const category of categories.rows) {
    const orders = rows.filter((row) => row.device_category_id === category.id);
    const transaction = redis.multi().del(dispatchQueueKey(category.id));
    if (orders.length > 0) {
      transaction.zAdd(dispatchQueueKey(category.id), orders.map((row) => ({
        score: new Date(row.created_at).getTime(), value: String(row.id)
      })));
    }
    await transaction.exec();
  }
  return rows.length;
}

export async function claimNextDispatchOrder({ redis, categoryId, dispatcherId }) {
  const orderId = await redis.eval(CLAIM_NEXT_ORDER, {
    keys: [dispatchQueueKey(categoryId)],
    arguments: ["dispatch:lease:", String(dispatcherId), "300000"]
  });
  return orderId === null || orderId === false ? null : Number(orderId);
}
