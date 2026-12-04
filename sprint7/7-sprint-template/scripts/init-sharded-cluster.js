function requireEnvironmentVariable(name) {
  const value = process.env[name];

  if (!value) {
    throw new Error(`${name} is required`);
  }

  return value;
}

const shard1ReplicaSet = requireEnvironmentVariable("MONGO_SHARD1_REPLICA_SET");
const shard2ReplicaSet = requireEnvironmentVariable("MONGO_SHARD2_REPLICA_SET");
const applicationDatabaseName = requireEnvironmentVariable("MONGO_APP_DATABASE");
const applicationUsername = requireEnvironmentVariable("MONGO_APP_USERNAME");
const applicationPassword = requireEnvironmentVariable("MONGO_APP_PASSWORD");
const analystUsername = requireEnvironmentVariable("MONGO_ANALYST_USERNAME");
const analystPassword = requireEnvironmentVariable("MONGO_ANALYST_PASSWORD");
const collectionName = requireEnvironmentVariable("MONGO_DEMO_COLLECTION");
const adminDatabase = db.getSiblingDB("admin");

function addShardIfMissing(shardName, connectionString) {
  const shards = adminDatabase.runCommand({ listShards: 1 }).shards;

  if (!shards.some((shard) => shard._id === shardName)) {
    printjson(adminDatabase.runCommand({
      addShard: connectionString,
      name: shardName
    }));
  }
}

addShardIfMissing("shard1", `${shard1ReplicaSet}/shard1:27017`);
addShardIfMissing("shard2", `${shard2ReplicaSet}/shard2:27017`);

const applicationDatabase = db.getSiblingDB(applicationDatabaseName);

if (applicationDatabase.getUser(applicationUsername)) {
  applicationDatabase.updateUser(applicationUsername, {
    pwd: applicationPassword,
    roles: [{ role: "readWrite", db: applicationDatabaseName }]
  });
} else {
  applicationDatabase.createUser({
    user: applicationUsername,
    pwd: applicationPassword,
    roles: [{ role: "readWrite", db: applicationDatabaseName }]
  });
}

if (applicationDatabase.getUser(analystUsername)) {
  applicationDatabase.updateUser(analystUsername, {
    pwd: analystPassword,
    roles: [{ role: "read", db: applicationDatabaseName }]
  });
} else {
  applicationDatabase.createUser({
    user: analystUsername,
    pwd: analystPassword,
    roles: [{ role: "read", db: applicationDatabaseName }]
  });
}

const validator = {
  $jsonSchema: {
    bsonType: "object",
    required: ["tenantId", "seedId", "eventType", "createdAt"],
    properties: {
      tenantId: { bsonType: "string", minLength: 1 },
      seedId: { bsonType: "long" },
      eventType: { bsonType: "string", minLength: 1 },
      createdAt: { bsonType: "date" },
      amount: { bsonType: ["double", "decimal", "int", "long"] }
    }
  }
};

if (applicationDatabase.getCollectionNames().includes(collectionName)) {
  applicationDatabase.runCommand({
    collMod: collectionName,
    validator,
    validationLevel: "strict",
    validationAction: "error"
  });
} else {
  applicationDatabase.createCollection(collectionName, {
    validator,
    validationLevel: "strict",
    validationAction: "error"
  });
}

const collection = applicationDatabase[collectionName];
collection.createIndex({ tenantId: "hashed" }, { name: "ix_tenant_hashed" });
collection.createIndex(
  { tenantId: 1, seedId: 1 },
  { name: "ix_tenant_seed" }
);
collection.createIndex(
  { eventType: 1, createdAt: -1 },
  { name: "ix_event_type_created_at" }
);

const namespace = `${applicationDatabaseName}.${collectionName}`;
const collectionMetadata = db.getSiblingDB("config").collections.findOne({ _id: namespace });

if (!collectionMetadata || collectionMetadata.dropped) {
  printjson(adminDatabase.runCommand({
    shardCollection: namespace,
    key: { tenantId: "hashed" }
  }));
}

print(`Initialized sharded collection: ${namespace}`);
