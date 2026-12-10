# Демонстрация спринта 7

Выполнять команды по порядку из каталога `sprint7` в одном терминале. Отчёты работают с
MongoDB сервисного центра, а эксперимент по шардированию проходит на учебной коллекции `events`.

## Подготовка стенда для отчётов

Подготовить `.env` в Sprint 8 по его [README.md](../sprint8/README.md). Команды поднимут отдельный
Compose-проект со свежими томами и свободными портами. При запуске API заполнит коллекции MongoDB
из данных сервисного центра в PostgreSQL.

```sh
cd ../sprint8
reports_project="dms-sprint7-reports-$(date +%s)"
POSTGRES_HOST_PORT=0 MONGO_HOST_PORT=0 REDIS_HOST_PORT=0 HTTP_HOST_PORT=0 \
  docker compose -p "$reports_project" up --build -d --wait api
api="http://$(docker compose -p "$reports_project" port api 8080)"
curl -fsS --max-time 5 --retry 8 --retry-all-errors --retry-delay 1 \
  -w '\n' "$api/analytics/intakes/by-category"
mongo_db="$(docker compose -p "$reports_project" exec -T api printenv MONGO_APP_DATABASE)"
mongo_uri="mongodb://$(docker compose -p "$reports_project" port mongo 27017)/$mongo_db"
cd ../sprint7/7-sprint-template
```

Проверочный запрос возвращает два приёма в категории `1` и один в категории `2`.

## Обязательно

### 1. Отчёт с $lookup и $unwind

```sh
mongosh "$mongo_uri" --quiet --file scripts/report-lookup-unwind.js
```

Ожидаются три записи по заявкам. У заявки `1` видны модель Samsung Galaxy A54 из профиля
устройства и состояние экрана «трещина в углу» из параметров приёмки.

### 2. Отчёт с $facet

```sh
mongosh "$mongo_uri" --quiet --file scripts/report-facet.js
```

`byCategory` показывает два устройства в категории `1` и одно в категории `2`.
В `byModel` видны два Lenovo ThinkPad T14 и один Samsung Galaxy A54.

### 3–4. Материализованный отчёт и его полное перестроение

```sh
mongosh "$mongo_uri" --quiet --file scripts/build-materialized-report.js
mongosh "$mongo_uri" --quiet --file scripts/build-materialized-report.js
mongosh "$mongo_uri" --quiet --eval 'print(db.intake_category_summary.countDocuments({}))'
```

Оба запуска выведут `_id: "intakes_by_category"`, два приёма в категории `1` и один в категории
`2`. При повторном запуске `generatedAt` меняется, а количество документов отчёта остаётся `1`.
Допустимое устаревание в один час задано в [политике обновления](7-sprint-template/REPORT-POLICY-TEMPLATE.md).

### 6. Распределение по двум шардам и сравнение маршрутизации

Команды выполняются из `sprint7/7-sprint-template`. Если кластер уже запущен, загрузить его
переменные окружения и перейти к блоку «Показать распределение и маршрутизацию». Для запуска
с нуля подготовить `.env` со следующими переменными, подставив свои пароли:

```dotenv
MONGO_ROOT_USERNAME=demo_root
MONGO_ROOT_PASSWORD=replace-root-password
MONGO_APP_DATABASE=service_center_analytics
MONGO_APP_USERNAME=demo_app
MONGO_APP_PASSWORD=replace-app-password
MONGO_ANALYST_USERNAME=demo_analyst
MONGO_ANALYST_PASSWORD=replace-analyst-password
MONGO_DEMO_COLLECTION=events
MONGO_SEED_DOCUMENTS=50000
```

Только для нового кластера с пустыми томами создать ключ и запустить стенд:

```sh
export MONGO_KEYFILE_PATH="$(mktemp /tmp/sprint7-mongo-keyfile.XXXXXX)"
openssl rand -base64 -out "$MONGO_KEYFILE_PATH" 756
shards_project=sprint-07-mongodb-sharding
docker compose -p "$shards_project" up -d
test "$(docker wait "$(docker compose -p "$shards_project" ps -aq cluster-init)")" = 0
```

#### Показать распределение и маршрутизацию

```sh
shards_project=sprint-07-mongodb-sharding

shard_script() {
  docker compose -p "$shards_project" --profile tools run --rm --no-deps client \
    /scripts/app-client.sh --file "/scripts/$1"
}

# Если коллекция уже заполнена, пропустить загрузку.
shard_script seed-data.js
shard_script distribution.js
shard_script routing-comparison.js
```

При стандартном наборе `distribution.js` показывает 50 000 документов на двух шардах.
В [журнале эксперимента](7-sprint-template/EXPERIMENT-LOG-TEMPLATE.md) зафиксированы
25 500 на `shard1` и 24 500 на `shard2`. Запрос покупок с `tenantId: "tenant-042"`
обращается к одному шарду и возвращает 500 документов. Запрос всех покупок по `eventType`
обращается к обоим и возвращает 10 000 документов.

## Желательно

### 3. Третий многоступенчатый отчёт

```sh
mongosh "$mongo_uri" --quiet --file scripts/report-intakes-by-screen-condition.js
```

В `byScreenCondition` для категории `1` ожидаются два приёма с `null` (состояние экрана
не указано). Для категории `2` ожидается один приём с записью «трещина в углу».

## Восхитительно

### 3. Автоматическая проверка targeted и scatter-gather

```sh
shard_script routing-comparison.js
```

Это та же команда, что в пункте 6. `verification: "passed"` означает, что оба запроса вернули
документы, targeted затронул ровно один шард, а scatter-gather — минимум два.

## Ручная проверка реплик

Проверить роли трёх узлов. Пример для `shard1`:

```sh
node_uri='mongodb://127.0.0.1:27017/?directConnection=true'
for member in shard1 shard1-replica shard1-replica2; do
  docker exec "$shards_project-$member-1" mongosh "$node_uri" --quiet \
    --eval 'const h = db.hello(); printjson({node:h.me, primary:h.primary, secondary:h.secondary});'
done
```

Начинать проверку, когда есть один primary и две реплики с `secondary: true`.
Указать фактический primary и одну из оставшихся реплик. Для исходных ролей команды такие:

```sh
primary=shard1
replica=shard1-replica
docker stop "$shards_project-$primary-1"
docker exec "$shards_project-$replica-1" mongosh "$node_uri" --quiet \
  --eval 'print(db.hello().primary)'
```

Повторять последнюю команду до появления имени нового primary. Затем вернуть остановленный узел:

```sh
docker start "$shards_project-$primary-1"
docker exec "$shards_project-$primary-1" mongosh "$node_uri" --quiet \
  --eval 'const h = db.hello(); printjson({node:h.me, primary:h.primary, secondary:h.secondary});'
```

Вернувшийся узел может стать `SECONDARY`. После его восстановления повторить проверку для
`shard2`, `shard2-replica` и `shard2-replica2`, снова сверив текущий primary.

## Завершение демонстрации

Остановить отдельный стенд отчётов:

```sh
cd ../../sprint8
docker compose -p "$reports_project" down
```
