# Демонстрация РГР

## 1. Запуск в чистом окружении

```bash
./demo up
rgr() { ./demo compose "$@"; }
rgr ps

api="http://$(rgr port api 8080)"
report="$api/analytics/orders/queued-by-category"
curl -fsS --retry 8 --retry-all-errors --retry-delay 1 "$api/metrics" >/dev/null
printf 'Grafana: http://%s/d/dms-databases\n' "$(rgr port grafana 3000)"
```

## 2. Транзакционный сценарий — отмена заявки

```bash
curl -fsS -w '\n' -X POST "$api/orders/2/cancel" \
  -H 'Content-Type: application/json' -d '{"dispatcherId":1}'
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
redis_cli DEL dispatch:lease:1 >/dev/null
curl -fsS -w '\n' -X POST "$api/dispatch/categories/2/claim" \
  -H 'Content-Type: application/json' -d '{"dispatcherId":1}'
redis_cli TTL dispatch:lease:1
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
