#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
[[ $(hostname -s) == cv8479445 ]] || exit 1
db(){ docker compose -p migration -f compose.yml exec -T db psql -XqAt -v ON_ERROR_STOP=1 -U postgres -d mathlore "$@"; }
state(){ db -c "select tgenabled from pg_trigger where tgrelid='public.topic_sessions'::regclass and tgname='mathlore_pause_topic_session_writes'"; }
[[ $(state) == O ]] || exit 2
before=$(db < compare.sql)
echo "before $before"
rollback(){ db -c 'ALTER TABLE public.topic_sessions ENABLE TRIGGER mathlore_pause_topic_session_writes'; echo "restored $(state)"; }
trap rollback EXIT
db -c 'ALTER TABLE public.topic_sessions DISABLE TRIGGER mathlore_pause_topic_session_writes'
docker compose exec -T app node --input-type=module < lesson.mjs
after=$(db < compare.sql)
echo "after $after"
[[ "$before" == "$after" && $(state) == D ]] || exit 3
trap - EXIT
echo 'VPS lesson saving enabled'
