#!/bin/sh
set -eu

project="dms-sprint8-http-$(node -p 'require("node:crypto").randomUUID()')"
export POSTGRES_HOST_PORT=0 MONGO_HOST_PORT=0 REDIS_HOST_PORT=0 HTTP_HOST_PORT=0

compose() { docker compose --project-name "$project" "$@"; }
trap 'compose down --volumes --rmi local' EXIT

compose up --build --wait --wait-timeout 60 api
address=$(compose port api 8080)
HTTP_TEST_URL="http://$address" node --test test/http.integration.mjs
