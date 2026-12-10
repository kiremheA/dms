#!/bin/sh
set -eu

: "${REDIS_APP_PASSWORD:?Set REDIS_APP_PASSWORD in .env}"
compose="docker compose"

$compose up -d redis
wait_redis() {
  for attempt in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15; do
    if $compose exec -T -e REDISCLI_AUTH="$REDIS_APP_PASSWORD" redis \
      redis-cli --user sprint8_app PING 2>/dev/null | grep -qx PONG; then return; fi
    sleep 1
  done
  echo 'Redis did not become ready' >&2
  return 1
}
wait_redis

$compose exec -T -e REDISCLI_AUTH="$REDIS_APP_PASSWORD" redis \
  redis-cli --user sprint8_app SET dispatch:persistence-check preserved
$compose restart redis

wait_redis

$compose exec -T -e REDISCLI_AUTH="$REDIS_APP_PASSWORD" redis \
  redis-cli --user sprint8_app GET dispatch:persistence-check | grep -qx preserved
$compose exec -T -e REDISCLI_AUTH="$REDIS_APP_PASSWORD" redis \
  redis-cli --user sprint8_app DEL dispatch:persistence-check >/dev/null
printf '%s\n' 'AOF restart check passed.'
