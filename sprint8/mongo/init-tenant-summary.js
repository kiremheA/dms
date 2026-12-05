const database = db.getSiblingDB(process.env.MONGO_INITDB_DATABASE);
database.tenant_event_summary.createIndex({ tenantId: 1 }, { unique: true });
database.tenant_event_summary.updateOne(
  { tenantId: "tenant-001" },
  {
    $set: {
      tenantId: "tenant-001",
      tenantName: "Demo tenant",
      eventCount: 0,
      totalAmount: 0,
      lastEventAt: new Date("2026-01-01T00:00:00Z")
    }
  },
  { upsert: true }
);
