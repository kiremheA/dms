(
  set -e -o pipefail
  export LC_ALL=C PGTZ=UTC PGHOST=127.0.0.1
  export PGPORT="$(rgr port postgres 5432 | cut -d: -f2)"
  export PGUSER="$(rgr exec -T postgres printenv POSTGRES_USER)"
  export PGPASSWORD="$(rgr exec -T postgres printenv POSTGRES_PASSWORD)"
  export PGDATABASE="rgr_q1_$(date +%s)_$$"
  plans=$(mktemp -d)
  bash run_generator_script.sh dev "$PGDATABASE" 67
  psql -X -v ON_ERROR_STOP=1 -c 'SHOW server_version' -c 'ANALYZE'

  measure() {
    local plan="$plans/$1.txt"
    for run in 1 2 3 4 5; do
      psql -XAt -v ON_ERROR_STOP=1 -f generator/обязательное/q1.sql > "$plan"
      awk '/^Execution Time:/ {print $3}' "$plan"
    done | sort -n | awk -v phase="$1" '{print phase, $1, "мс"} NR == 3 {median=$1} END {print "Медиана:", median, "мс"}'
    grep -E '^Limit|Sort Key:|Index Scan using service_order_active_deadline' "$plan"
  }

  measure before
  psql -X -v ON_ERROR_STOP=1 -c "CREATE INDEX service_order_active_deadline
    ON service_order (deadline_at) WHERE status NOT IN ('issued', 'cancelled')"
  measure after
  printf 'Полные планы: %s\n' "$plans"
)
