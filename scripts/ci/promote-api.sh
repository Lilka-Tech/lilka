#!/usr/bin/env bash
set -Eeuo pipefail
test -s "$API_ENV_FILE"

compose=(
  docker compose
  --project-name "$API_COMPOSE_PROJECT"
  --env-file "$API_ENV_FILE"
  -f src/infrastructure/docker/compose.hostinger.yml
)
previous_container="$("${compose[@]}" ps --quiet lilka-api || true)"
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
  curl --fail --silent --show-error --retry 10 --retry-delay 2 --retry-connrefused http://127.0.0.1:3001/ready | grep --quiet '"status":"ready"'
}
trap rollback ERR

LILKA_API_IMAGE="$API_IMAGE" "${compose[@]}" up --detach --no-deps lilka-api

current_container="$("${compose[@]}" ps --quiet lilka-api)"
test "$(docker inspect --format '{{.Config.Image}}' "$current_container")" = "$API_IMAGE"

ready=false
for attempt in $(seq 1 30); do
  if curl --fail --silent --show-error http://127.0.0.1:3001/ready | grep --quiet '"status":"ready"'; then
    ready=true
    break
  fi
  echo "Waiting for the API to become ready ($attempt/30)..."
  sleep 2
done
test "$ready" = true
curl --fail --silent --show-error --retry 5 --retry-delay 3 https://api.lilka.tech/health | grep --quiet '"service":"lilka-api"'
curl --fail --silent --show-error --retry 5 --retry-delay 3 https://api.lilka.tech/ready | grep --quiet '"status":"ready"'

trap - ERR
echo "API deployment completed with image $API_IMAGE"
