# Демонстрация спринта 8

Выполнять команды из `sprint8` в одном терминале. Подготовить `.env` по [README.md](README.md).
Команды ниже используют отдельный Compose-проект со свежими томами и автоматически выбранными портами.

На исходных данных диспетчер `1`, заявка `1` ожидает в категории `2`, заявка `2` в ремонте,
заявка `3` уже выдана. Пункт 5 меняет статусы заявок `1` и `2`. Для повторного показа начать
с подготовки нового проекта.

## Подготовка стенда

```sh
set -a
. ./.env
set +a
export COMPOSE_PROJECT_NAME="dms-sprint8-demo-$(date +%s)"
export POSTGRES_HOST_PORT=0 MONGO_HOST_PORT=0 REDIS_HOST_PORT=0 HTTP_HOST_PORT=0
docker compose up --build -d --wait api
export HTTP_BASE_URL="http://$(docker compose port api 8080)"
api="$HTTP_BASE_URL"
report="$api/analytics/orders/queued-by-category"
cache_key=cache:orders:queued-by-category
curl -fsS --max-time 5 --retry 8 --retry-all-errors --retry-delay 1 "$api/metrics" >/dev/null

redis_cli() {
  docker compose exec -T -e REDISCLI_AUTH="$REDIS_APP_PASSWORD" redis \
    redis-cli --user sprint8_app "$@"
}
```

## Обязательно

### 1. Cache-aside для отчёта

```sh
redis_cli DEL "$cache_key"
curl -fsS -w '\n' "$report"
curl -fsS -w '\n' "$report"
redis_cli GET "$cache_key"
redis_cli TTL "$cache_key"
```

Ожидается `miss` → `hit`. `GET` показывает JSON под ключом, `TTL` — оставшееся время из 60 секунд.
Удаление ключа приложением после изменения заявки показано в отдельном блоке после бизнес-операций пункта 5.

### 2. Чтение отчёта при отказе Redis

```sh
docker compose stop redis
curl -fsS -w '\n' "$report"
docker compose up -d --wait redis
```

Во время остановки Redis отчёт возвращается с HTTP `200` и `cache: "bypass"`. Данные читаются из PostgreSQL.

### 3. Оперативная очередь и атомарный захват

```sh
curl -fsS --retry 5 --retry-delay 1 -w '\n' -X POST "$api/dispatch/queues/rebuild"
redis_cli ZRANGE dispatch:queue:2 0 -1 WITHSCORES

curl -fsS -w '\n' -X POST "$api/dispatch/categories/2/claim" \
  -H 'Content-Type: application/json' -d '{"dispatcherId":1}' &
curl -fsS -w '\n' -X POST "$api/dispatch/categories/2/claim" \
  -H 'Content-Type: application/json' -d '{"dispatcherId":1}' &
wait
redis_cli GET dispatch:lease:1
redis_cli TTL dispatch:lease:1
curl -fsS -w '\n' "$api/analytics/dispatch-queues/2"

# Сократить TTL выданного захвата в тестовом проекте.
redis_cli SET dispatch:lease:1 1 EX 2 XX
sleep 2
curl -fsS -w '\n' -X POST "$api/dispatch/categories/2/claim" \
  -H 'Content-Type: application/json' -d '{"dispatcherId":1}'
# Освободить тестовую заявку перед пунктом 5.
redis_cli DEL dispatch:lease:1
```

`ZRANGE` показывает ID заявки и её score — время создания. Из двух одновременных `claim` один вернёт
заявку `1`, второй — `serviceOrderId: null`. Значение ключа захвата — ID диспетчера `1`, TTL — до 300 секунд.
После истечения сокращённого TTL заявку можно взять снова. Перестроение очереди сохраняет действующие захваты.

### 4. ACL, AOF и перезапуск Redis

```sh
npm run test:redis-restart
redis_cli SET unrelated:test forbidden
redis_cli CONFIG GET appendonly
curl -fsS --retry 5 --retry-delay 1 "$api/analytics/dispatch-queues/2" >/dev/null
```

Первая команда проверяет сохранность контрольного значения после перезапуска. AOF хранится в томе `redis_data`
с настройкой `appendfsync everysec`. При аварийной потере хоста могут потеряться изменения после последнего fsync.
Две следующие возвращают `NOPERM` для чужого префикса ключа и административной команды.
Последний запрос дожидается, пока API снова сможет читать очередь из Redis.

### 5. Шесть бизнес-эндпоинтов

```sh
redis_cli DEL "$cache_key"
curl -fsS -w '\n' "$report"
curl -fsS -w '\n' "$api/analytics/intakes/by-category"
curl -fsS -w '\n' "$api/analytics/dispatch-queues/2"

curl -fsS -w '\n' -X POST "$api/dispatch/categories/2/claim" \
  -H 'Content-Type: application/json' -d '{"dispatcherId":1}'
curl -fsS -w '\n' -X POST "$api/orders/1/start-diagnosis" \
  -H 'Content-Type: application/json' -d '{"dispatcherId":1}'
curl -fsS -w '\n' -X POST "$api/orders/2/cancel" \
  -H 'Content-Type: application/json' -d '{"dispatcherId":1}'
```

Первые три запроса показывают отчёт, аналитику MongoDB и загрузку очереди из PostgreSQL и Redis.
Следующие три закрепляют заявку `1`, переводят её в `diagnosis` и отменяют заявку `2`.
В ответах на начало диагностики и отмену ожидается `cache: "invalidated"`.

#### Демонстрация пункта 1 — инвалидация после бизнес-операций

Выполнить сразу после пункта 5.

```sh
redis_cli TTL "$cache_key"
curl -fsS -w '\n' "$report"
```

`TTL` вернёт `-2`, потому что ключ удалён. Отчёт вернёт `miss` и `queuedOrders: 0` для категории `2`.

### 6. OpenAPI, валидация и единый формат ошибок

```sh
sed -n '127,162p' openapi.yaml
curl -sS -i -w '\n' -X POST "$api/dispatch/categories/2/claim" \
  -H 'Content-Type: application/json' -d '{"dispatcherId":0}'
curl -sS -i -w '\n' -X POST "$api/orders/999999/cancel" \
  -H 'Content-Type: application/json' -d '{"dispatcherId":1}'
curl -sS -i -w '\n' -X POST "$api/orders/3/cancel" \
  -H 'Content-Type: application/json' -d '{"dispatcherId":1}'
```

Запросы возвращают `400`, `404` и `409` соответственно. В каждом теле есть `error.code` и `error.message`.

### 7. Воспроизводимый запуск, миграции и генератор

Запуск с новыми томами выполнен в блоке «Подготовка стенда».

```sh
docker compose ps
docker compose logs --no-log-prefix postgres | grep '00-init-database.sql'
GENERATOR_MODE=dev docker compose --profile experiments run --build --rm generator
```

В журнале PostgreSQL виден запуск скрипта миграций и загрузки `seed.sql`. Генератор создаёт 15 000 заявок.
CSV и `setval.sql` сохраняются в `/generated` в томе `generated_data`.

### 8. Владение данными, каталог событий и сценарии отказов

Схема владения данными и будущие события описаны в [DATA-OWNERSHIP.md](DATA-OWNERSHIP.md) и
[EVENTS.md](EVENTS.md). Отказ Redis показан в пункте 2.

#### Отказ MongoDB

```sh
docker compose stop mongo
curl -sS -i -w '\n' "$api/analytics/intakes/by-category"
curl -fsS -w '\n' "$report"
docker compose up -d --wait mongo
curl -fsS --retry 5 --retry-delay 1 -w '\n' "$api/analytics/intakes/by-category"
```

Аналитика приёмок возвращает `503`, отчёт по заявкам остаётся доступен. После запуска MongoDB аналитика снова работает.

#### Отказ PostgreSQL

```sh
redis_cli DEL "$cache_key"
curl -fsS -w '\n' "$report"
docker compose stop postgres
curl -fsS -w '\n' "$report"
redis_cli DEL "$cache_key"
curl -sS -i -w '\n' "$report"
docker compose up -d --wait postgres
curl -fsS --retry 5 --retry-delay 1 -w '\n' "$report"
```

При остановленном PostgreSQL заполненный кэш даёт `200` и `hit` в пределах TTL. После удаления ключа
отчёт возвращает `503` с `dependency_unavailable`. После запуска PostgreSQL отчёт пересчитывается.
Если инвалидация была недоступна, прежний кэш истекает по исходному TTL 60 секунд.

## Желательно

### Метрики кэша

```sh
redis_cli DEL "$cache_key"
curl -fsS -w '\n' "$report"
curl -fsS -w '\n' "$report"
curl -fsS -w '\n' "$api/metrics"
```

`/metrics` показывает `hitRate`, `missRate` и `averageResultTimeMs` за время работы API.

### Интеграционные HTTP-тесты

```sh
npm run test:http
```

Четыре теста проверяют все шесть бизнес-операций, ошибки и метрики на отдельном Compose-стенде.
`npm test` отдельно проверяет логику кэша и очереди модульными тестами.

## Восхитительно

### Автоматизированный сценарий отказа Redis

```sh
npm run test:redis-failure
```

Скрипт останавливает Redis, подтверждает `bypass`, затем запускает Redis и проверяет пересборку очереди.
Успешный сценарий завершится сообщением `Redis failure scenario passed.`

## Завершение демонстрации

```sh
docker compose down
```
