#!/bin/sh
set -eu

: "${REDIS_APP_PASSWORD:?Set REDIS_APP_PASSWORD in .env}"
compose="docker compose"

$compose up -d redis
until $compose exec -T -e REDISCLI_AUTH="$REDIS_APP_PASSWORD" redis \
  redis-cli --user sprint8_app PING | grep -qx PONG; do sleep 1; done

$compose exec -T -e REDISCLI_AUTH="$REDIS_APP_PASSWORD" redis \
  redis-cli --user sprint8_app SET dispatch:persistence-check preserved
$compose restart redis

until $compose exec -T -e REDISCLI_AUTH="$REDIS_APP_PASSWORD" redis \
  redis-cli --user sprint8_app PING | grep -qx PONG; do sleep 1; done

$compose exec -T -e REDISCLI_AUTH="$REDIS_APP_PASSWORD" redis \
  redis-cli --user sprint8_app GET dispatch:persistence-check | grep -qx preserved
$compose exec -T -e REDISCLI_AUTH="$REDIS_APP_PASSWORD" redis \
  redis-cli --user sprint8_app DEL dispatch:persistence-check >/dev/null
printf '%s\n' 'AOF restart check passed.'
