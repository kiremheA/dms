function requireEnvironmentVariable(name) {
  const value = process.env[name];

  if (!value) {
    throw new Error(`${name} is required`);
  }

  return value;
}

const databaseName = requireEnvironmentVariable("MONGO_APP_DATABASE");
const collectionName = requireEnvironmentVariable("MONGO_DEMO_COLLECTION");
const collection = db.getSiblingDB(databaseName)[collectionName];

const report = collection.aggregate([
  {
    $group: {
      _id: { tenantId: "$tenantId", eventType: "$eventType" },
      events: { $sum: 1 },
      amount: { $sum: "$amount" },
      lastEventAt: { $max: "$createdAt" }
    }
  },
  { $sort: { "_id.tenantId": 1, "_id.eventType": 1 } },
  {
    $group: {
      _id: "$_id.tenantId",
      events: { $sum: "$events" },
      amount: { $sum: "$amount" },
      lastEventAt: { $max: "$lastEventAt" },
      byEventType: {
        $push: {
          eventType: "$_id.eventType",
          events: "$events",
          amount: { $round: ["$amount", 2] }
        }
      }
    }
  },
  {
    $project: {
      _id: 0,
      tenantId: "$_id",
      events: 1,
      amount: { $round: ["$amount", 2] },
      lastEventAt: 1,
      byEventType: 1
    }
  },
  { $sort: { tenantId: 1 } }
]).toArray();

printjson(report);
