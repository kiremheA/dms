#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
# The RGR stack can run alongside sprint 8 and locally installed databases.
export POSTGRES_HOST_PORT=${POSTGRES_HOST_PORT:-0}
export MONGO_HOST_PORT=${MONGO_HOST_PORT:-0}
export REDIS_HOST_PORT=${REDIS_HOST_PORT:-0}
export HTTP_HOST_PORT=${HTTP_HOST_PORT:-18080}
exec docker compose -p "${COMPOSE_PROJECT_NAME:-dms-rgr-monitoring}" --env-file sprint8/.env \
  -f sprint8/compose.yaml -f monitoring/compose.monitoring.yaml "$@"
