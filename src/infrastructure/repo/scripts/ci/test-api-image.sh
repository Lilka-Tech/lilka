#!/usr/bin/env bash
set -Eeuo pipefail
: "${API_TEST_IMAGE:?Validated API image is required}"
: "${API_TEST_DATABASE_URL:?Dedicated test PostgreSQL URL reachable from Docker is required}"
fixture="$(mktemp -d)"
export API_COMPOSE_PROJECT="lilka-ci-rollback-$$"
export API_COMPOSE_FILE="$fixture/compose.yml" API_ENV_FILE="$fixture/test.env"
export API_LOCAL_URL="http://127.0.0.1:${API_TEST_PORT:-33001}" API_PUBLIC_URL="http://127.0.0.1:${API_TEST_PORT:-33001}"
export API_READY_ATTEMPTS=10
bad_image="lilka-ci-unready:$$"
cleanup() {
  LILKA_API_IMAGE="$API_TEST_IMAGE" docker compose --project-name "$API_COMPOSE_PROJECT" --env-file "$API_ENV_FILE" -f "$API_COMPOSE_FILE" down --remove-orphans >/dev/null 2>&1 || true
  docker image rm "$bad_image" >/dev/null 2>&1 || true
  rm -rf "$fixture"
}
trap cleanup EXIT
cat > "$API_COMPOSE_FILE" <<'COMPOSE'
services:
  lilka-api:
    image: ${LILKA_API_IMAGE}
    ports: ["127.0.0.1:${API_TEST_PORT:-33001}:3001"]
    extra_hosts: ["host.docker.internal:host-gateway"]
    env_file: test.env
COMPOSE
cat > "$API_ENV_FILE" <<ENV
DATABASE_URL=$API_TEST_DATABASE_URL
DATABASE_SSL=false
API_JWT_SECRET=lilka-ci-isolated-api-test-secret-0001
GOOGLE_CLIENT_ID=lilka-ci-test-only
ENV
API_IMAGE="$API_TEST_IMAGE" bash src/infrastructure/repo/scripts/ci/promote-api.sh
cat > "$fixture/Dockerfile" <<DOCKER
FROM $API_TEST_IMAGE
CMD ["bun", "-e", "Bun.serve({port:3001,fetch:()=>Response.json({status:'not-ready'})})"]
DOCKER
docker build --quiet -t "$bad_image" "$fixture" >/dev/null
# A failed health check must return failure and restore the previously healthy image.
if API_READY_ATTEMPTS=2 API_IMAGE="$bad_image" bash src/infrastructure/repo/scripts/ci/promote-api.sh; then
  echo 'Unready image was incorrectly accepted' >&2
  exit 1
fi
container="$(LILKA_API_IMAGE="$API_TEST_IMAGE" docker compose --project-name "$API_COMPOSE_PROJECT" --env-file "$API_ENV_FILE" -f "$API_COMPOSE_FILE" ps --quiet lilka-api)"
test "$(docker inspect --format '{{.Config.Image}}' "$container")" = "$API_TEST_IMAGE"
curl --fail --silent --show-error "$API_LOCAL_URL/ready" | grep --quiet '"status":"ready"'
echo 'Validated image health/readiness and real Docker rollback passed.'
