function requireEnvironmentVariable(name) {
  const value = process.env[name];

  if (!value) {
    throw new Error(`${name} is required`);
  }

  return value;
}

function collectShardNames(value, names = new Set()) {
  if (Array.isArray(value)) {
    value.forEach((item) => collectShardNames(item, names));
    return names;
  }

  if (!value || typeof value !== "object") {
    return names;
  }

  if (typeof value.shardName === "string") {
    names.add(value.shardName);
  }

  Object.values(value).forEach((item) => collectShardNames(item, names));
  return names;
}

function summarize(explain) {
  const executionStats = explain.executionStats || {};

  return {
    shards: Array.from(collectShardNames(explain)).sort(),
    nReturned: executionStats.nReturned,
    executionTimeMillis: executionStats.executionTimeMillis,
    totalKeysExamined: executionStats.totalKeysExamined,
    totalDocsExamined: executionStats.totalDocsExamined
  };
}

function assertRouting(name, summary, expectedShardCount) {
  if (summary.nReturned === 0) {
    throw new Error(`${name} query returned no documents`);
  }

  if (expectedShardCount === 1 && summary.shards.length !== 1) {
    throw new Error(`${name} query must target exactly one shard`);
  }

  if (expectedShardCount > 1 && summary.shards.length < expectedShardCount) {
    throw new Error(`${name} query must target more than one shard`);
  }
}

const databaseName = requireEnvironmentVariable("MONGO_APP_DATABASE");
const collectionName = requireEnvironmentVariable("MONGO_DEMO_COLLECTION");
const collection = db.getSiblingDB(databaseName)[collectionName];
const targetedFilter = {
  tenantId: "tenant-042",
  eventType: "purchase"
};
const scatterGatherFilter = {
  eventType: "purchase"
};
const targetedExplain = collection.find(targetedFilter).explain("executionStats");
const scatterGatherExplain = collection.find(scatterGatherFilter).explain("executionStats");
const targetedSummary = summarize(targetedExplain);
const scatterGatherSummary = summarize(scatterGatherExplain);

assertRouting("Targeted", targetedSummary, 1);
assertRouting("Scatter-gather", scatterGatherSummary, 2);

printjson({
  verification: "passed",
  shardKey: { tenantId: "hashed" },
  targeted: {
    filter: targetedFilter,
    summary: targetedSummary
  },
  scatterGather: {
    filter: scatterGatherFilter,
    summary: scatterGatherSummary
  }
});
