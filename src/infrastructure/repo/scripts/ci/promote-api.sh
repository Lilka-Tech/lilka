#!/usr/bin/env bash
set -Eeuo pipefail
test -s "$API_ENV_FILE"
export LILKA_API_IMAGE="$API_IMAGE"
local_url="${API_LOCAL_URL:-http://127.0.0.1:3001}"
public_url="${API_PUBLIC_URL:-https://api.lilka.tech}"
wait_ready() {
  for attempt in $(seq 1 "${API_READY_ATTEMPTS:-30}"); do
    if curl --fail --silent --show-error "$local_url/ready" | grep --quiet '"status":"ready"'; then return 0; fi
    echo "Waiting for API readiness ($attempt)..."
    sleep 2
  done
  return 1
}

compose=(
  docker compose
  --project-name "$API_COMPOSE_PROJECT"
  --env-file "$API_ENV_FILE"
  -f "${API_COMPOSE_FILE:-src/infrastructure/deploy/docker/compose.hostinger.yml}"
)
previous_container="$("${compose[@]}" ps --quiet lilka-api)"
previous_image=""
if test -n "$previous_container"; then
  previous_image="$(docker inspect --format '{{.Config.Image}}' "$previous_container")"
fi

rollback() {
  trap - ERR
  if test -z "$previous_image"; then
    echo 'API deployment failed and no previous image was available for rollback.' >&2
    return
  fi
  echo "Rolling API back to $previous_image"
  LILKA_API_IMAGE="$previous_image" "${compose[@]}" up --detach --no-deps lilka-api
  wait_ready
}
trap rollback ERR

LILKA_API_IMAGE="$API_IMAGE" "${compose[@]}" up --detach --no-deps lilka-api

current_container="$("${compose[@]}" ps --quiet lilka-api)"
test "$(docker inspect --format '{{.Config.Image}}' "$current_container")" = "$API_IMAGE"

wait_ready
curl --fail --silent --show-error --retry 5 --retry-delay 3 "$public_url/health" | grep --quiet '"service":"lilka-api"'
curl --fail --silent --show-error --retry 5 --retry-delay 3 "$public_url/ready" | grep --quiet '"status":"ready"'

trap - ERR
echo "API deployment completed with image $API_IMAGE"
