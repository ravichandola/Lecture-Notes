#!/usr/bin/env bash
# Runs the NoteStream admin console locally. See backend/README.md.
#
#   npm run console -- you@example.com   start everything and make that account the platform operator
#   npm run console                      start everything
#   npm run console -- stop              stop everything (the local database is kept)
set -euo pipefail
cd "$(dirname "$0")/.."
# The Supabase CLI reads <workdir>/supabase (config, migrations, templates).
sb() { supabase --workdir src/admin-console/backend/database "$@"; }

say() { printf '\n▶ %s\n' "$*"; }
die() { printf '\n✖ %s\n' "$*" >&2; exit 1; }

command -v docker >/dev/null || die 'Docker is not installed. Install Docker Desktop, then run this again.'
docker info >/dev/null 2>&1 || die 'Docker is not running. Start Docker Desktop, then run this again.'

if ! command -v supabase >/dev/null; then
  command -v brew >/dev/null || die 'Install the Supabase CLI first: https://supabase.com/docs/guides/local-development/cli/getting-started'
  say 'Installing the Supabase CLI (first run only)'
  brew install supabase/tap/supabase
fi

[ -f .env.saas ] || cp deploy/.env.saas.example .env.saas
# This script writes local keys into .env.saas, so it must never touch a staging or production file.
current_url=$(sed -n 's/^SUPABASE_URL=//p' .env.saas)
case "$current_url" in
  ''|http://127.0.0.1:*|http://localhost:*|http://host.docker.internal:*) ;;
  *) die '.env.saas points to a hosted Supabase project. This script is only for the local setup.' ;;
esac

if [ "${1:-}" = stop ]; then
  docker compose -f deploy/compose.yaml --env-file .env.saas down
  sb stop
  exit 0
fi

email=${1:-}
if [ -n "$email" ] && ! [[ "$email" =~ ^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$ ]]; then
  die "Not an email address: $email"
fi

say 'Starting the local database and sign-in (the first run downloads images and takes a few minutes)'
sb status >/dev/null 2>&1 || sb start

status=$(sb status -o env)
value() { printf '%s\n' "$status" | sed -n "s/^$1=//p" | tr -d '"'; }
publishable=$(value PUBLISHABLE_KEY); publishable=${publishable:-$(value ANON_KEY)}
secret=$(value SECRET_KEY); secret=${secret:-$(value SERVICE_ROLE_KEY)}
api=$(value API_URL)
[ -n "$publishable" ] && [ -n "$secret" ] && [ -n "$api" ] || die 'Could not read the keys from "supabase status".'
# The role key is a JWT; the admin API accepts it as a bearer token.
service_jwt=$(value SERVICE_ROLE_KEY)

set_env() {
  local tmp
  tmp=$(mktemp)
  grep -v "^$1=" .env.saas > "$tmp" || true
  printf '%s=%s\n' "$1" "$2" >> "$tmp"
  cat "$tmp" > .env.saas
  rm -f "$tmp"
}
set_env SUPABASE_URL "http://host.docker.internal:${api##*:}"
set_env SUPABASE_PUBLISHABLE_KEY "$publishable"
set_env SUPABASE_SERVICE_ROLE_KEY "$secret"

say 'Starting the console'
docker compose -f deploy/compose.yaml --env-file .env.saas up --build -d

port=$(sed -n 's/^NOTESTREAM_PORT=//p' .env.saas)
url="http://localhost:${port:-8787}"
for _ in $(seq 1 60); do
  curl -fsS "$url/healthz" >/dev/null 2>&1 && break
  sleep 1
done
curl -fsS "$url/healthz" >/dev/null 2>&1 || die 'The console did not start. See: docker compose -f deploy/compose.yaml --env-file .env.saas logs console'

if [ -n "$email" ]; then
  say "Making $email the platform operator"
  # Creates the confirmed account if it is new; an existing one is left as it is.
  curl -sS -o /dev/null -X POST "$api/auth/v1/admin/users" \
    -H "apikey: ${service_jwt:-$secret}" -H "Authorization: Bearer ${service_jwt:-$secret}" \
    -H 'Content-Type: application/json' -d "{\"email\":\"$email\",\"email_confirm\":true}"
  # The email matched the pattern above, so it is safe inside the quotes.
  added=$(docker exec -i supabase_db_notestream psql -U postgres -d postgres -v ON_ERROR_STOP=1 -tA <<SQL
insert into notestream.operators (user_id)
select id from auth.users where lower(email) = lower('$email') and email_confirmed_at is not null
on conflict do nothing;
select count(*) from notestream.operators o join auth.users u on u.id = o.user_id where lower(u.email) = lower('$email');
SQL
)
  [ "$(printf '%s\n' "$added" | tail -1)" = 1 ] || die "Could not make $email an operator. Sign in once with it, then run this again."
fi

say "Console ready: $url"
echo "  Sign-in codes arrive at: http://127.0.0.1:55324"
echo "  First admin sign-in: press 'Verify MFA' and scan the code with an authenticator app."
echo "  Stop with: npm run console -- stop"
if [ -z "${NO_OPEN:-}" ] && command -v open >/dev/null; then open "$url"; open http://127.0.0.1:55324; fi
