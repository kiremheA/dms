#!/bin/sh
set -eu
: "${REDIS_APP_PASSWORD:?Set REDIS_APP_PASSWORD}"
: "${HTTP_BASE_URL:=http://localhost:${HTTP_HOST_PORT:-8080}}"
trap 'docker compose start redis >/dev/null 2>&1 || true' EXIT
docker compose stop redis
curl --fail --silent --show-error --max-time 10 \
  "$HTTP_BASE_URL/analytics/orders/queued-by-category" | grep -F '"cache":"bypass"'
docker compose start redis
for attempt in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15; do
  if docker compose exec -T -e REDISCLI_AUTH="$REDIS_APP_PASSWORD" redis \
    redis-cli --user sprint8_app PING 2>/dev/null | grep -qx PONG; then break; fi
  sleep 1
done
rebuilt=false
for attempt in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15; do
  if curl --fail --silent --max-time 5 -X POST \
    "$HTTP_BASE_URL/dispatch/queues/rebuild" | grep -E '"queued":[0-9]+'; then
    rebuilt=true
    break
  fi
  sleep 1
done
[ "$rebuilt" = true ] || { echo 'API did not reconnect to Redis' >&2; exit 1; }
trap - EXIT
printf '\n%s\n' 'Redis failure scenario passed.'
