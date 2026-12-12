#!/bin/sh
set -eu
export POSTGRES_HOST_AUTH_METHOD=trust
# Start the official image with no TCP listener. All checks use its local socket.
docker-entrypoint.sh postgres -c listen_addresses= &
server_pid=$!
trap 'kill "$server_pid" 2>/dev/null || true' EXIT
until pg_isready -q -U postgres && psql -X -U postgres -Atqc "select pg_postmaster_start_time() is not null and current_setting('listen_addresses') = ''" 2>/dev/null | grep -q t; do
  kill -0 "$server_pid"
  sleep 1
done
psql -X -v ON_ERROR_STOP=1 -U postgres <<'SQL'
create schema auth;
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz);
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb; $$;
create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt() ->> 'sub')::uuid; $$;
grant usage on schema auth to anon, authenticated, service_role;
SQL
# Apply every migration in filename order, exactly as a fresh project receives them.
for migration in /workspace/src/admin-console/backend/database/supabase/migrations/*.sql; do
  psql -X -v ON_ERROR_STOP=1 -U postgres -f "$migration"
done
psql -X -v ON_ERROR_STOP=1 -U postgres -f /workspace/tests/database/workspace.sql
