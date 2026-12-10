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
    $project: {
      _id: 0,
      service_order_id: 1,
      device_id: "$device.device_id",
      category_id: "$device.category_id",
      model: "$device.parameters.model",
      reception_parameters: 1
    }
  },
  { $sort: { service_order_id: 1 } }
]).toArray();

printjson(report);
