# Sprint 8 — сервисный центр

## Запуск

```sh
cd /Users/kirill/VScode/dmss/dms/sprint8
cp .env.example .env
docker compose up --build -d
curl -X POST http://localhost:8080/dispatch/queues/rebuild
```

Перед запуском задать пароли в `.env`. Если порты заняты, изменить
`HTTP_HOST_PORT`, `POSTGRES_HOST_PORT`, `MONGO_HOST_PORT`, `REDIS_HOST_PORT`.
Подключения между контейнерами используют внутренние порты и от этих настроек не зависят.

На новых томах PostgreSQL последовательно применяет миграции 1–7 и `seed.sql`.
При запуске API параметры существующих устройств и приёмов переносятся в MongoDB
через upsert с `$setOnInsert`: повторный запуск сохраняет уже существующие документы.
Для нового запуска прежние тома удалять не требуется.

## Обязательные бизнес-endpoints

| Операция | Назначение | Хранилища |
|---|---|---|
| `GET /analytics/orders/queued-by-category` | Количество ожидающих заявок и самая ранняя дата по категориям; cache-aside | PostgreSQL, Redis |
| `GET /analytics/intakes/by-category` | Количество приёмов по категориям через `$lookup` и `$group` | MongoDB |
| `GET /analytics/dispatch-queues/{categoryId}` | Загрузка очереди: всего, занято, доступно; название категории | PostgreSQL, Redis |
| `POST /dispatch/categories/{categoryId}/claim` | Временно взять следующую заявку | PostgreSQL, Redis |
| `POST /orders/{serviceOrderId}/start-diagnosis` | Начать диагностику взятой заявки и записать историю | PostgreSQL, Redis |
| `POST /orders/{serviceOrderId}/cancel` | Отменить незакрытую заявку и записать историю | PostgreSQL, Redis |

Служебное `POST /dispatch/queues/rebuild` восстанавливает очередь и не входит в шесть.
Существующий `GET /metrics` также не входит в шесть. Контракт: `openapi.yaml`.

## Кэширование

Кэшируется SQL-отчёт, объединяющий категории, устройства и ожидающие заявки.
Ключ `cache:orders:queued-by-category`, тип String, значение JSON, TTL 60 секунд.
Hit возвращает Redis; miss считает отчёт в PostgreSQL и заполняет Redis;
при отказе Redis отчёт читается из PostgreSQL с `cache: "bypass"`.
После успешного начала диагностики или отмены ключ удаляется.
Если инвалидация недоступна, ответ сообщает `expires_within_60_seconds`;
после восстановления Redis ранее сохранённое значение ограничено исходным TTL.
При внешних изменениях PostgreSQL отчёт также обновится не позднее истечения TTL.

## Проверки и генерация

```sh
npm ci
npm test
set -a; . ./.env; set +a
npm run test:redis-restart
npm run test:redis-failure
docker compose --profile experiments run --build --rm generator
```

`npm run test:http` проверяет шесть бизнес-операций, ошибки и метрики кэша
на отдельном Compose-стенде с PostgreSQL, MongoDB и Redis.

Генератор использует существующий `generator/main.cpp`, seed 67. Режим `dev`
создаёт 15 000 заявок; `GENERATOR_MODE=load` — 600 000. CSV и `setval.sql`
сохраняются в том `generated_data` в `/generated`; генератор не заменяет данные
работающего приложения. В тяжёлом режиме запускается только по профилю `experiments`.

Владение данными: `DATA-OWNERSHIP.md`. Будущие события: `EVENTS.md`.
Демонстрация и сценарии отказа: `DEMO.md`.
