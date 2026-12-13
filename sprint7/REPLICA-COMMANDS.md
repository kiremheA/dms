# Добавление недостающей реплики

```sh
source "$(git rev-parse --show-toplevel)/.demo/sprint7.sh"

shard_compose up -d shard1-replica2
shard_compose run --rm --no-deps shards-init
```

## Остановка и запуск всех узлов шарда

```sh
shard_compose stop shard1 shard1-replica shard1-replica2
shard_compose ps -a shard1 shard1-replica shard1-replica2

shard_compose start shard1 shard1-replica shard1-replica2
shard_script routing-comparison.js
```
