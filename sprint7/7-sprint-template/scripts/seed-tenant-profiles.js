function requireEnvironmentVariable(name) {
  const value = process.env[name];

  if (!value) {
    throw new Error(`${name} is required`);
  }

  return value;
}

const databaseName = requireEnvironmentVariable("MONGO_APP_DATABASE");
const eventsCollectionName = requireEnvironmentVariable("MONGO_DEMO_COLLECTION");
const database = db.getSiblingDB(databaseName);
const events = database[eventsCollectionName];
const tenantProfiles = database.tenant_profiles;
const tenantIds = events.distinct("tenantId");

if (tenantIds.length === 0) {
  throw new Error("Seed events before creating tenant profiles");
}

tenantProfiles.bulkWrite(
  tenantIds.map((tenantId) => ({
    updateOne: {
      filter: { tenantId },
      update: { $set: { tenantId, name: `Tenant ${tenantId}` } },
      upsert: true
    }
  })),
  { ordered: false }
);

tenantProfiles.createIndex({ tenantId: 1 }, { unique: true, name: "tenant_id_unique" });
printjson({ tenantProfiles: tenantProfiles.countDocuments({}) });
