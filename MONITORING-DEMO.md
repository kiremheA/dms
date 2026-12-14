# Демонстрация метрик в Grafana

Если стенд запущен через `./demo up`, выполнить:

```sh
rgr() { ./demo compose "$@"; }
```

Для стенда, запущенного через `./monitoring/compose.sh`, выполнить:

```sh
rgr() { ./monitoring/compose.sh "$@"; }
```

Задать адрес API и вывести ссылку на дашборд.

```sh
api="http://$(rgr port api 8080)"
report="$api/analytics/orders/queued-by-category"
printf 'Grafana: http://%s/d/dms-databases\n' "$(rgr port grafana 3000)"
```

После каждой команды дать Grafana 5–15 секунд на обновление. Графики активности показывают изменения в скользящем окне в одну минуту. Число откатов на отдельной карточке считается за пять минут.

## PostgreSQL

### SQL-запросы и фиксации

Выполнить 20 отдельных `SELECT`. Поднимутся график **«PostgreSQL · SQL-запросы»** и линия фиксаций на графике **«PostgreSQL · транзакции»**.

```sh
rgr exec -T postgres sh -c '
  for i in $(seq 20); do
    echo "SELECT count(*) FROM service_order;"
  done | psql -XqAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" >/dev/null
'
```

### Откаты

Выберите выданную заявку из текущих данных. Каждая попытка отмены возвращает `HTTP 409` и вызывает откат. Смотреть линию откатов на графике **«PostgreSQL · транзакции»** и карточку **«PostgreSQL · откаты за 5 мин»**.

```sh
closed_order=$(rgr exec -T postgres sh -c 'exec psql -XAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" "$@"' sh \
  -F ' ' -c "SELECT id, dispatcher_id FROM service_order WHERE status = 'issued' ORDER BY id LIMIT 1")
for i in 1 2 3; do
  curl -sS -o /dev/null -w 'HTTP %{http_code}\n' \
    -X POST "$api/orders/${closed_order% *}/cancel" \
    -H 'Content-Type: application/json' -d "{\"dispatcherId\":${closed_order#* }}"
done
```

## MongoDB

### Агрегации

Запросить отчёт «Приёмки по категориям» десять раз. На графике **«MongoDB · операции»** поднимется линия `aggregate`.

```sh
for i in $(seq 10); do
  curl -fsS "$api/analytics/intakes/by-category" >/dev/null
done
```

### Чтение и запись

Временная коллекция получает десять вставок и десять чтений, затем удаляется. На графике **«MongoDB · операции»** поднимутся линии `find` и записей.

```sh
rgr exec -T mongo mongosh --quiet --eval '
  const c = db.getSiblingDB(process.env.MONGO_INITDB_DATABASE)
              .getCollection("monitoring_demo_" + Date.now());
  for (let i = 0; i < 10; i++) {
    c.insertOne({i});
    c.findOne({i});
  }
  c.drop();
'
```

## Redis

### Команды и память

Записать 16 ключей по 64 КиБ. На графике **«Redis · команды»** появится всплеск, а карточка **«Redis · память»** покажет прирост примерно на 1 МиБ. Ключи истекут через 90 секунд.

```sh
rgr exec -T redis sh -c '
  export REDISCLI_AUTH="$REDIS_APP_PASSWORD"
  data=$(head -c 65536 /dev/zero | tr "\\000" x)
  for i in $(seq 16); do
    redis-cli --user sprint8_app SET "cache:monitoring-demo:$$:$i" "$data" EX 90
  done
'
```

### Подключённые клиенты

Смотреть карточку **«Redis · клиенты» прямо во время выполнения**. Команда держит пять соединений открытыми примерно 20 секунд. В предыдущей проверке число клиентов выросло с 3 до 8. После завершения оно вернётся к фоновому уровню.

```sh
rgr exec -T redis sh -c '
  export REDISCLI_AUTH="$REDIS_APP_PASSWORD"
  for i in 1 2 3 4 5; do
    redis-cli --user sprint8_app -r 20 -i 1 PING >/dev/null &
  done
  wait
'
```

## Доступность и uptime

Останавливать по одной базе. Дождаться, пока её карточка **«доступность»** покажет «Недоступна». Затем запустить базу и дождаться статуса «Доступна». Карточка **«uptime»** покажет времяпосле нового запуска.

### Redis

```sh
rgr stop redis
curl -fsS -w '\n' "$report"
```

Пока Redis остановлен, SQL-отчёт работает через PostgreSQL и возвращает `cache: "bypass"`. После показа красного индикатора запустить Redis.

```sh
rgr up -d --wait redis
```

### PostgreSQL и MongoDB

Показать смену состояния PostgreSQL, дождаться восстановления и повторить для MongoDB. Команды запуска выполнять после того, как Grafana покажет отказ.

```sh
rgr stop postgres
# После смены индикатора
rgr up -d --wait postgres
```

```sh
rgr stop mongo
# После смены индикатора
rgr up -d --wait mongo
```
