# Демонстрация РГР

## 1. Запуск в чистом окружении

```bash
./demo up
rgr() { ./demo compose "$@"; }
db() { rgr exec -T postgres sh -c 'exec psql -XAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" "$@"' sh "$@"; }
rgr ps

api="http://$(rgr port api 8080)"
report="$api/analytics/orders/queued-by-category"
curl -fsS --retry 8 --retry-all-errors --retry-delay 1 "$api/metrics" >/dev/null
printf 'Grafana: http://%s/d/dms-databases\n' "$(rgr port grafana 3000)"
```

## 2. Транзакционный сценарий — отмена заявки

```bash
read -r order_id dispatcher_id < <(db -F ' ' -c \
  "SELECT id, dispatcher_id FROM service_order WHERE status = 'in_repair' ORDER BY id LIMIT 1")
curl -fsS -w '\n' -X POST "$api/orders/$order_id/cancel" \
  -H 'Content-Type: application/json' -d "{\"dispatcherId\":$dispatcher_id}"
```

## 3. SQL-отчёт — ожидающие заявки по категориям

```bash
curl -fsS -w '\n' "$report"
```

## 4. MongoDB-отчёт — приёмки по категориям

```bash
curl -fsS -w '\n' "$api/analytics/intakes/by-category"
```

## 5. Cache miss → cache hit

```bash
redis_cli() {
  rgr exec -T redis sh -c 'REDISCLI_AUTH="$REDIS_APP_PASSWORD" exec redis-cli --user sprint8_app "$@"' sh "$@"
}
redis_cli DEL cache:orders:queued-by-category
curl -fsS -w '\n' "$report"
curl -fsS -w '\n' "$report"
```

## 6. Redis — временный захват заявки диспетчером

```bash
curl -fsS -w '\n' -X POST "$api/dispatch/queues/rebuild"
category_id=$(db -c "SELECT d.device_category_id FROM service_order o
  JOIN device d ON d.id = o.device_id WHERE o.status = 'queued' ORDER BY o.id LIMIT 1")
claim=$(curl -fsS -X POST "$api/dispatch/categories/$category_id/claim" \
  -H 'Content-Type: application/json' -d "{\"dispatcherId\":$dispatcher_id}")
printf '%s\n' "$claim"
claimed_order=$(printf '%s\n' "$claim" | sed -nE 's/.*"serviceOrderId":([0-9]+).*/\1/p')
test -n "$claimed_order" && redis_cli TTL "dispatch:lease:$claimed_order"
```

## 7. Отказ Redis и восстановление

```bash
rgr stop redis
curl -fsS -w '\n' "$report"
rgr up -d --wait redis
curl -fsS --retry 8 --retry-all-errors --retry-delay 1 -w '\n' \
  -X POST "$api/dispatch/queues/rebuild"
```

## 8. Оптимизация поиска просроченных заявок

```bash
./demo experiment
```

## 9. Ответственность хранилищ

```bash
cat sprint8/DATA-OWNERSHIP.md
```

## 10. Архитектура следующего семестра

```bash
grep -E '^  /' sprint8/openapi.yaml
cat sprint8/EVENTS.md
```
