const report = db.order_intake_parameters.aggregate([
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
    $group: {
      _id: {
        categoryId: "$device.category_id",
        screenCondition: { $ifNull: ["$reception_parameters.screen_condition", null] }
      },
      intakeCount: { $sum: 1 }
    }
  },
  { $sort: { "_id.categoryId": 1, "_id.screenCondition": 1 } },
  {
    $group: {
      _id: "$_id.categoryId",
      intakeCount: { $sum: "$intakeCount" },
      byScreenCondition: {
        $push: { screenCondition: "$_id.screenCondition", intakeCount: "$intakeCount" }
      }
    }
  },
  { $project: { _id: 0, categoryId: "$_id", intakeCount: 1, byScreenCondition: 1 } },
  { $sort: { categoryId: 1 } }
]).toArray();

printjson(report);
