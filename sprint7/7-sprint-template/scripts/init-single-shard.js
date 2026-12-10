const replicaSetName = process.env.SHARD_REPLICA_SET;
const memberHosts = (process.env.SHARD_MEMBERS || "")
  .split(",")
  .map((value) => value.trim())
  .filter(Boolean);

if (!replicaSetName || memberHosts.length !== 3) {
  throw new Error("SHARD_REPLICA_SET and three SHARD_MEMBERS are required");
}

let initialized = true;

try {
  rs.status();
} catch (error) {
  if (error.code === 94 || error.codeName === "NotYetInitialized") {
    initialized = false;
  } else {
    throw error;
  }
}

if (!initialized) {
  printjson(rs.initiate({
    _id: replicaSetName,
    members: memberHosts.map((host, index) => ({
      _id: index,
      host,
      priority: index === 0 ? 2 : 1
    }))
  }));
} else {
  const configuration = rs.conf();
  const configuredHosts = new Set(configuration.members.map((member) => member.host));
  const missingHosts = memberHosts.filter((host) => !configuredHosts.has(host));

  if (missingHosts.length > 0) {
    let nextMemberId = Math.max(...configuration.members.map((member) => member._id)) + 1;

    missingHosts.forEach((host) => {
      configuration.members.push({ _id: nextMemberId, host, priority: 1 });
      nextMemberId += 1;
    });

    printjson(rs.reconfig(configuration));
  } else {
    print(`${replicaSetName} already contains all three members.`);
  }
}
