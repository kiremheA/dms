function requireEnvironmentVariable(name) {
  const value = process.env[name];

  if (!value) {
    throw new Error(`${name} is required`);
  }

  return value;
}

const databaseName = requireEnvironmentVariable("MONGO_APP_DATABASE");
const collectionName = requireEnvironmentVariable("MONGO_DEMO_COLLECTION");
const database = db.getSiblingDB(databaseName);
const events = database[collectionName];
const reportCollectionName = "tenant_event_summary";

events.aggregate([
  {
    $group: {
      _id: "$tenantId",
      eventCount: { $sum: 1 },
      totalAmount: { $sum: "$amount" },
      lastEventAt: { $max: "$createdAt" }
    }
  },
  {
    $lookup: {
      from: "tenant_profiles",
      localField: "_id",
      foreignField: "tenantId",
      as: "tenant"
    }
  },
  { $unwind: "$tenant" },
  {
    $project: {
      _id: 1,
      tenantId: "$_id",
      tenantName: "$tenant.name",
      eventCount: 1,
      totalAmount: { $round: ["$totalAmount", 2] },
      lastEventAt: 1
    }
  },
  {
    $merge: {
      into: reportCollectionName,
      on: "_id",
      whenMatched: "replace",
      whenNotMatched: "insert"
    }
  }
]);

printjson({
  reportCollection: reportCollectionName,
  documents: database[reportCollectionName].countDocuments({})
});
