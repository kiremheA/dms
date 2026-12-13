# Мониторинг баз данных для РГР

## Запуск

Выполняй команды из корня проекта. Для первого запуска подготовь `sprint8/.env` из шаблона.

```sh
test -f sprint8/.env || cp sprint8/.env.example sprint8/.env
./monitoring/compose.sh up -d --build --wait
```

Открой [дашборд Grafana](http://127.0.0.1:3000/d/dms-databases) или страницу [целей Prometheus](http://127.0.0.1:9090/targets).
API доступен на `http://127.0.0.1:18080`. Grafana автоматически загружает дашборд и источник данных.
Веб-интерфейсы доступны на loopback, для Grafana включён просмотр без входа.
Prometheus опрашивает три экспортера раз в 5 секунд. Для графиков прироста нужны хотя бы два замера.

Скрипт объединяет `sprint8/compose.yaml` и `monitoring/compose.monitoring.yaml` в отдельный проект
`dms-rgr-monitoring` со своими томами. На новых томах создаются схема и демонстрационные данные.
При занятых портах передай `GRAFANA_HOST_PORT`, `PROMETHEUS_HOST_PORT` или `HTTP_HOST_PORT` перед командой запуска.
`MONITOR_PASSWORD` задаёт пароль отдельной учётной записи мониторинга PostgreSQL и Redis. По умолчанию используется локальный демонстрационный пароль.

## Что показывает дашборд

| База | Метрики |
|---|---|
| PostgreSQL | Доступность, uptime, выполненные SQL-команды за минуту, фиксации и откаты, отдельный счётчик откатов за пять минут |
| MongoDB | Доступность, uptime, команды `aggregate` и `find`, операции записи за минуту |
| Redis | Доступность, uptime, команды в секунду, использованная память, подключённые клиенты |

Доступность показывает, смог ли экспортер подключиться к базе. При потере связи Prometheus с экспортером отображается «Нет данных».
Счётчик SQL-команд берётся из `pg_stat_statements` для пользователя приложения в его базе. Он включает команды транзакций.
Фиксации и откаты берутся из `pg_stat_database` для всей базы приложения. Фиксации включают служебные запросы.
Счётчики операций MongoDB и Redis относятся ко всему процессу базы. Prometheus оценивает прирост счётчиков по периодическим замерам.

Подбор панелей основан на примерах преподавателя. Для MongoDB выбраны панели активности одного сервера, поскольку итоговый стенд запускает один `mongod`.
[PostgreSQL](https://grafana.com/grafana/dashboards/9628-postgresql-database/) · [MongoDB](https://grafana.com/grafana/dashboards/25802-mongodb-replica-set-full-overview/) · [Redis](https://grafana.com/grafana/dashboards/25843-redis-overview/)

## Проверка на защите

```sh
api="http://$(./monitoring/compose.sh port api 8080)"
curl -fsS "$api/analytics/orders/queued-by-category"
curl -fsS "$api/analytics/intakes/by-category"
curl -sS -i -X POST "$api/orders/3/cancel" \
  -H 'Content-Type: application/json' -d '{"dispatcherId":1}'
```

На демонстрационных данных заявка № 3 уже выдана. Попытка отмены возвращает `409` и увеличивает счётчик откатов PostgreSQL.
Через несколько секунд в Grafana виден прирост SQL-команд, агрегаций и откатов.

```sh
./monitoring/compose.sh stop redis
curl -fsS "$api/analytics/orders/queued-by-category"
```

Дождись статуса «Недоступна» для Redis. PostgreSQL и MongoDB остаются доступны. Отчёт продолжает работать с `cache: "bypass"`.
Верни Redis командой `./monitoring/compose.sh start redis`. Статус сменится на «Доступна», а uptime начнёт отсчитываться с нового запуска.

Чтобы остановить стенд и сохранить данные, выполни `./monitoring/compose.sh down`.
