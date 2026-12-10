const [report] = db.device_parameters.aggregate([
  {
    $facet: {
      byCategory: [
        { $group: { _id: "$category_id", deviceCount: { $sum: 1 } } },
        { $sort: { _id: 1 } }
      ],
      byModel: [
        { $group: { _id: { $ifNull: ["$parameters.model", null] }, deviceCount: { $sum: 1 } } },
        { $sort: { _id: 1 } }
      ]
    }
  }
]).toArray();

printjson(report);
