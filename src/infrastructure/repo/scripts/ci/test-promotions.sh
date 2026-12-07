#!/usr/bin/env bash
# Exercises the actual promotion scripts against local files and deterministic command doubles.
set -euo pipefail
fixture="$(mktemp -d)"
trap 'rm -rf "$fixture"' EXIT
mkdir -p "$fixture/bin" "$fixture/web/releases/old" "$fixture/source/assets"
printf old > "$fixture/web/releases/old/version.txt"
printf '<html>old</html>' > "$fixture/web/releases/old/index.html"
ln -s "$fixture/web/releases/old" "$fixture/web/current"
printf new > "$fixture/source/version.txt"
printf '<html>new</html>' > "$fixture/source/index.html"
cat > "$fixture/bin/curl" <<'STUB'
#!/usr/bin/env bash
if test "${API_TEST:-}" = true; then
  if test "$(cat "$FIXTURE/image")" != old-image; then exit 22; fi
  printf '{"status":"ready","service":"lilka-api"}'
else
  if [[ "$*" == *version.txt* ]]; then cat "$WEBSITE_ROOT/current/version.txt"; exit; fi
  if test "${FAIL_NEW:-}" = true && test "$(cat "$WEBSITE_ROOT/current/version.txt")" = new; then exit 22; fi
  printf ok
fi
STUB
cat > "$fixture/bin/docker" <<'STUB'
#!/usr/bin/env bash
case "$*" in
  *'ps --quiet'*) printf old-container ;;
  inspect*) cat "$FIXTURE/image" ;;
  *'up --detach'*) printf '%s' "$LILKA_API_IMAGE" > "$FIXTURE/image" ;;
esac
STUB
printf '#!/usr/bin/env bash\nexit 0\n' > "$fixture/bin/sleep"
chmod +x "$fixture/bin/"*
export PATH="$fixture/bin:$PATH" FIXTURE="$fixture"
export WEBSITE_ROOT="$fixture/web" WEBSITE_SOURCE="$fixture/source" GITHUB_SHA=new GITHUB_RUN_ATTEMPT=1
export FAIL_NEW=true
if bash src/infrastructure/repo/scripts/ci/promote-website.sh; then echo 'Broken website unexpectedly promoted' >&2; exit 1; fi
test "$(cat "$WEBSITE_ROOT/current/version.txt")" = old
unset FAIL_NEW
export GITHUB_RUN_ATTEMPT=2
bash src/infrastructure/repo/scripts/ci/promote-website.sh
test "$(cat "$WEBSITE_ROOT/current/version.txt")" = new
export API_TEST=true API_ENV_FILE="$fixture/api.env" API_IMAGE=new-image API_COMPOSE_PROJECT=test
printf fixture > "$API_ENV_FILE"
printf old-image > "$fixture/image"
if bash src/infrastructure/repo/scripts/ci/promote-api.sh; then echo 'Broken API unexpectedly promoted' >&2; exit 1; fi
test "$(cat "$fixture/image")" = old-image
echo 'Website success, website rollback and API rollback verified.'
