\set ON_ERROR_STOP on
\getenv admin_password POSTGRES_PASSWORD
\getenv app_password POSTGRES_PASSWORD
\getenv analyst_password POSTGRES_PASSWORD
\i /demo/roles.sql
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_user;
