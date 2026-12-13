#!/bin/bash
set -eu -o pipefail
export LC_ALL=C
export PGDATABASE="rgr_q1_$(cat /proc/sys/kernel/random/uuid | tr -d '-')"
trap 'dropdb --if-exists "$PGDATABASE"' EXIT
bash run_generator_script.sh dev "$PGDATABASE" 67
psql -X -v ON_ERROR_STOP=1 -c 'SELECT count(*) AS orders FROM service_order' -c ANALYZE
measure() {
    for run in 1 2 3 4 5; do
        psql -XAt -v ON_ERROR_STOP=1 -f generator/обязательное/q1.sql > /tmp/plan
        awk '/^Execution Time:/ {print $3}' /tmp/plan
    done | sort -n | awk -v phase="$1" '{print phase, $1, "мс"} NR==3 {m=$1} END {print "Медиана:", m, "мс"}'
    cat /tmp/plan
}
measure before
psql -X -v ON_ERROR_STOP=1 -c "CREATE INDEX service_order_active_deadline
    ON service_order (deadline_at) WHERE status NOT IN ('issued', 'cancelled')"
measure after
