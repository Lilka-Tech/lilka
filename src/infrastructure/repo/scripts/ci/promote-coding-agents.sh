#!/usr/bin/env bash
set -Eeuo pipefail
test -s "$CODING_AGENTS_ENV_FILE"
export LILKA_CODING_AGENTS_IMAGE="$CODING_AGENTS_IMAGE"
local_url="${CODING_AGENTS_LOCAL_URL:-http://127.0.0.1:3003}"
public_url="${CODING_AGENTS_PUBLIC_URL:-https://coding.lilka.tech}"
wait_ready() {
  for attempt in $(seq 1 "${CODING_AGENTS_READY_ATTEMPTS:-30}"); do
    if curl --fail --silent --show-error "$local_url/ready" | grep --quiet '"status":"ready"'; then return 0; fi
    echo "Waiting for coding-agents readiness ($attempt)..."
    sleep 2
  done
  return 1
}
compose=(
  docker compose
  --project-name "$CODING_AGENTS_COMPOSE_PROJECT"
  --env-file "$CODING_AGENTS_ENV_FILE"
  -f "${CODING_AGENTS_COMPOSE_FILE:-src/infrastructure/deploy/docker/compose.hostinger.yml}"
)
previous_container="$("${compose[@]}" ps --quiet lilka-coding-agents)"
previous_image=""
if test -n "$previous_container"; then
  previous_image="$(docker inspect --format '{{.Config.Image}}' "$previous_container")"
fi
rollback() {
  trap - ERR
  if test -z "$previous_image"; then
    echo 'Coding-agents deployment failed and no previous image was available for rollback.' >&2
    return
  fi
  echo "Rolling coding-agents back to $previous_image"
  LILKA_CODING_AGENTS_IMAGE="$previous_image" "${compose[@]}" up --detach --no-deps lilka-coding-agents
  wait_ready
}
trap rollback ERR
LILKA_CODING_AGENTS_IMAGE="$CODING_AGENTS_IMAGE" "${compose[@]}" up --detach --no-deps lilka-coding-agents lilka-coding-runner
current_container="$("${compose[@]}" ps --quiet lilka-coding-agents)"
test "$(docker inspect --format '{{.Config.Image}}' "$current_container")" = "$CODING_AGENTS_IMAGE"
wait_ready
curl --fail --silent --show-error --retry 5 --retry-delay 3 "$public_url/health" | grep --quiet '"service":"lilka-coding-agents"'
curl --fail --silent --show-error --retry 5 --retry-delay 3 "$public_url/ready" | grep --quiet '"status":"ready"'
trap - ERR
echo "Coding-agents deployment completed with image $CODING_AGENTS_IMAGE"
