#!/bin/sh
set -eu

data_dir=$(mktemp -d)
trap 'rm -rf "$data_dir"' EXIT
cd "$data_dir"
dms-generator 67 . dev /usr/local/share/dms-generator

{
    for migration in /migrations/[1-7]_*.sql; do
        printf '\\i %s\n' "$migration"
    done
    for table in device_category repair_norm work_service staff master_specialization customer device part \
                 service_order order_status_history malfunction master_assignment diagnosis estimate \
                 estimate_version estimate_line part_movement work invoice payment; do
        printf '%s\n' "\\copy $table FROM '$table.csv' WITH (FORMAT csv, DELIMITER ';')"
    done
    printf '\\i setval.sql\n'
} | psql -X -q -v ON_ERROR_STOP=1 --single-transaction -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f -
