export async function initializeParameters({ postgres, database }) {
  const devices = database.collection("device_parameters");
  const intakes = database.collection("order_intake_parameters");
  await devices.createIndex({ device_id: 1 }, { unique: true });
  await intakes.createIndex({ service_order_id: 1 }, { unique: true });
  await intakes.createIndex({ device_profile_id: 1 });
  const { rows: deviceRows } = await postgres.query(
    "SELECT id, device_category_id, parameters FROM device ORDER BY id"
  );
  if (deviceRows.length > 0) {
    await devices.bulkWrite(deviceRows.map((row) => ({ updateOne: {
      filter: { device_id: row.id },
      update: { $setOnInsert: {
        device_id: row.id, category_id: row.device_category_id, parameters: row.parameters
      } },
      upsert: true
    } })));
  }
  const profiles = new Map((await devices.find({}, { projection: { device_id: 1 } }).toArray())
    .map((profile) => [profile.device_id, profile._id]));
  const { rows } = await postgres.query(
    "SELECT id, device_id, reception_parameters FROM service_order ORDER BY id"
  );
  if (rows.length > 0) {
    await intakes.bulkWrite(rows.map((row) => ({ updateOne: {
      filter: { service_order_id: row.id },
      update: { $setOnInsert: {
        service_order_id: row.id, device_profile_id: profiles.get(row.device_id),
        reception_parameters: row.reception_parameters
      } },
      upsert: true
    } })));
  }
}
