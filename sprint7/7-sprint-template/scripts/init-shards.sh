#!/bin/sh
set -eu

: "${MONGO_SHARD1_REPLICA_SET:?MONGO_SHARD1_REPLICA_SET is required}"
: "${MONGO_SHARD2_REPLICA_SET:?MONGO_SHARD2_REPLICA_SET is required}"
: "${MONGO_ROOT_USERNAME:?MONGO_ROOT_USERNAME is required}"
: "${MONGO_ROOT_PASSWORD:?MONGO_ROOT_PASSWORD is required}"

replica_set_mongosh() {
  mongosh --quiet "mongodb://$members/?replicaSet=$replica_set&serverSelectionTimeoutMS=2000" \
    --username "$MONGO_ROOT_USERNAME" \
    --password "$MONGO_ROOT_PASSWORD" \
    --authenticationDatabase admin "$@"
}

initialize_shard() {
  shard="$1"
  replica_set="$2"
  members="${shard}:27017,${shard}-replica:27017,${shard}-replica2:27017"

  attempt=0
  until replica_set_mongosh \
    --eval 'quit(db.adminCommand({ ping: 1 }).ok ? 0 : 2)' >/dev/null 2>&1; do
    attempt=$((attempt + 1))
    if [ "$attempt" -ge 60 ]; then
      echo "$replica_set did not accept authenticated connections in time." >&2
      exit 1
    fi
    sleep 2
  done

  SHARD_REPLICA_SET="$replica_set" \
  SHARD_MEMBERS="$members" \
    replica_set_mongosh --file /scripts/init-single-shard.js

  attempt=0
  until replica_set_mongosh \
    --eval 'quit(db.hello().isWritablePrimary ? 0 : 2)' >/dev/null 2>&1; do
    attempt=$((attempt + 1))
    if [ "$attempt" -ge 60 ]; then
      echo "${replica_set} did not elect a primary in time." >&2
      exit 1
    fi
    sleep 2
  done
}

initialize_shard shard1 "$MONGO_SHARD1_REPLICA_SET"
initialize_shard shard2 "$MONGO_SHARD2_REPLICA_SET"

echo "Shard replica sets are ready."
