#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
umask 077
dir=$(mktemp -d)
project=lesson$(openssl rand -hex 8)
export POSTGRES_PASSWORD=$(openssl rand -hex 24)
export DB_API_JWT_SECRET=$(openssl rand -hex 32)
pw=$(openssl rand -hex 24)
export PGRST_DB_URI="postgres://archi_authenticator:$pw@db:5432/mathlore"
install -m 0444 ../server.js "$dir/server.js"
export TEST_SERVER="$dir/server.js"
cat > "$dir/test.yml" <<'EOF'
services:
  app:
    image: migration-app
    volumes:
      - ${TEST_SERVER}:/app/server.js:ro
    ports: !reset []
    environment:
      JWT_SECRET: ${DB_API_JWT_SECRET}
      SEED_TASKS: "false"
EOF
teststack(){ docker compose -p "$project" -f compose.yml -f "$dir/test.yml" "$@"; }
live(){ env -u POSTGRES_PASSWORD -u DB_API_JWT_SECRET -u PGRST_DB_URI docker compose -p migration -f compose.yml exec -T db "$@"; }
digest(){ live psql -XqAt -v ON_ERROR_STOP=1 -U postgres -d mathlore < compare.sql; }
before=$(digest)
echo "before $before"
finish(){
 teststack down -v --timeout 5 > /dev/null 2>&1 || echo 'cleanup failed'
 echo "after $(digest)"
 unlink "$dir/server.js"
 unlink "$dir/test.yml"
 rmdir "$dir"
}
trap finish EXIT
teststack up --wait db
db(){ teststack exec -T db psql -Xq -v ON_ERROR_STOP=1 -U postgres -d mathlore; }
printf "CREATE ROLE archi_app NOLOGIN NOINHERIT; CREATE ROLE archi_authenticator LOGIN NOINHERIT PASSWORD '%s'; GRANT archi_app TO archi_authenticator; DROP SCHEMA public;\n" "$pw" | db
live pg_dump -U postgres -d mathlore --schema-only -n public -O | db
echo 'ALTER TABLE public.topic_sessions DISABLE TRIGGER mathlore_pause_topic_session_writes;' | db
teststack up -d --no-build db-api app
sleep 12
teststack exec -T app node --input-type=module < lesson.mjs
echo 'LESSON OK'
