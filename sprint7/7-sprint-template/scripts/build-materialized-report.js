db.order_intake_parameters.aggregate([
  {
    $lookup: {
      from: "device_parameters",
      localField: "device_profile_id",
      foreignField: "_id",
      as: "device"
    }
  },
  { $unwind: "$device" },
  {
    $facet: {
      byCategory: [
        { $group: { _id: "$device.category_id", intakeCount: { $sum: 1 } } },
        { $project: { _id: 0, categoryId: "$_id", intakeCount: 1 } },
        { $sort: { categoryId: 1 } }
      ]
    }
  },
  { $set: { _id: "intakes_by_category", generatedAt: "$$NOW" } },
  {
    $merge: {
      into: "intake_category_summary",
      on: "_id",
      whenMatched: "replace",
      whenNotMatched: "insert"
    }
  }
]).toArray();

printjson(db.intake_category_summary.findOne({ _id: "intakes_by_category" }));
