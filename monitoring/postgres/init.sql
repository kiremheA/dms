BEGIN;
CREATE EXTENSION IF NOT EXISTS pg_stat_statements;
SELECT 'CREATE ROLE dms_monitor LOGIN'
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'dms_monitor')
\gexec
\getenv monitor_password MONITOR_PASSWORD
ALTER ROLE dms_monitor PASSWORD :'monitor_password';
GRANT pg_monitor TO dms_monitor;
COMMIT;
