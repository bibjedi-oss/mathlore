#!/usr/bin/env bash
set -euo pipefail
umask 077
folder=b1gjv6lmpe50b4vo1j4d
account=archi-filter
name=mathlore-privacy-filter
base=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
sa=$(yc iam service-account get --folder-id "$folder" --name "$account" --format json | jq -er .id)
ids=$(yc serverless function list --folder-id "$folder" --format json)
id=$(jq -r --arg n "$name" '.[] | select(.name==$n) | .id' <<< "$ids")
if [[ -z "$id" ]]; then
  ticket_public=${FILTER_TICKET_VERIFY_KEY:?Set FILTER_TICKET_VERIFY_KEY before deployment}
  private=$(openssl genpkey -algorithm ED25519 | openssl pkcs8 -topk8 -nocrypt -outform DER | base64 -w0)
  id=$(yc serverless function create --folder-id "$folder" --name "$name" --format json | jq -er .id)
  created=true
else
  version=$(yc serverless function version list --function-id "$id" --format json | jq -er '.[] | select((.tags // []) | index("$latest")) | .id')
  existing=$(yc serverless function version get --id "$version" --format json)
  private=$(jq -er '.environment.FILTER_SIGNING_KEY' <<< "$existing")
  ticket_public=${FILTER_TICKET_VERIFY_KEY:-$(jq -er '.environment.FILTER_TICKET_VERIFY_KEY' <<< "$existing")}
  unset existing
  created=false
fi
[[ "$ticket_public" =~ ^[A-Za-z0-9+/]{59}=$ ]] || exit 1
public=$(printf '%s' "$private" | base64 -d | openssl pkey -inform DER -pubout -outform DER | base64 -w0)
git -C "$base/.." archive --format=zip --output="$tmp/function.zip" HEAD:privacy entry.js index.mjs filter.mjs incidents.mjs
yc serverless function version create --function-id "$id" --runtime nodejs22 --entrypoint entry.handler \
  --memory 256m --execution-timeout 60s --service-account-id "$sa" --source-path "$tmp/function.zip" \
  --environment "FILTER_TICKET_VERIFY_KEY=$ticket_public" \
  --environment "ARCHI_FILTER_FOLDER_ID=$folder" --environment "FILTER_SIGNING_KEY=$private" \
  --environment "FILTER_ORIGINS=https://mathlore.onrender.com;https://archimath.ru;https://www.archimath.ru;https://mathlore.ru;https://www.mathlore.ru${FILTER_EXTRA_ORIGIN:+;$FILTER_EXTRA_ORIGIN}" \
  --format json > /dev/null
if [[ "$created" == true ]]; then yc serverless function allow-unauthenticated-invoke "$id" >/dev/null; fi
printf 'FILTER_URL=https://functions.yandexcloud.net/%s\nFILTER_VERIFY_KEY=%s\n' "$id" "$public"
