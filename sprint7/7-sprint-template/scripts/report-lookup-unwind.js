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
  { $match: { eventType: "purchase" } },
  {
    $lookup: {
      from: "tenant_profiles",
      localField: "tenantId",
      foreignField: "tenantId",
      as: "tenant"
    }
  },
  { $unwind: "$tenant" },
  {
    $project: {
      _id: 0,
      tenantId: 1,
      tenantName: "$tenant.name",
      createdAt: 1,
      amount: 1
    }
  },
  { $sort: { tenantId: 1, createdAt: -1 } }
]).toArray();

printjson(report);
