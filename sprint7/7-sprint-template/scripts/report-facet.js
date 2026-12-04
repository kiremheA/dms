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
    $facet: {
      eventsByType: [
        { $group: { _id: "$eventType", events: { $sum: 1 }, amount: { $sum: "$amount" } } },
        { $sort: { _id: 1 } }
      ],
      eventsByAmount: [
        {
          $bucket: {
            groupBy: "$amount",
            boundaries: [0, 25, 50, 75, 100],
            default: "outside",
            output: { events: { $sum: 1 }, amount: { $sum: "$amount" } }
          }
        }
      ]
    }
  }
]).toArray();

printjson(report[0]);
