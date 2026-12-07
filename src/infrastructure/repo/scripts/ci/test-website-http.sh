#!/usr/bin/env bash
# Linux: exercise the actual atomic promotion/rollback against a real HTTP server.
set -Eeuo pipefail
fixture="$(mktemp -d)"
server_pid=""
cleanup() { if test -n "$server_pid"; then kill "$server_pid" 2>/dev/null || true; fi; rm -rf "$fixture"; }
trap cleanup EXIT
mkdir -p "$fixture/root/releases/old/assets" "$fixture/source/assets"
printf old > "$fixture/root/releases/old/version.txt"
printf new > "$fixture/source/version.txt"
for route in index.html privacy terms retention contribute contributors robots.txt sitemap.xml; do
  printf healthy > "$fixture/root/releases/old/$route"
  printf healthy > "$fixture/source/$route"
done
ln -s "$fixture/root/releases/old" "$fixture/root/current"
cat > "$fixture/server.mjs" <<'SERVER'
const server = Bun.serve({port: 0, hostname: '127.0.0.1', async fetch(request) {
  const path = new URL(request.url).pathname;
  const file = Bun.file(`${process.env.WEBSITE_ROOT}/current${path === '/' ? '/index.html' : path}`);
  return await file.exists() ? new Response(file) : new Response('missing', {status: 404});
}});
await Bun.write(process.env.PORT_FILE, String(server.port));
SERVER
export WEBSITE_ROOT="$fixture/root" WEBSITE_SOURCE="$fixture/source"
PORT_FILE="$fixture/port" bun "$fixture/server.mjs" &
server_pid=$!
for attempt in $(seq 1 100); do test ! -s "$fixture/port" || break; sleep 0.1; done
export WEBSITE_URL="http://127.0.0.1:$(cat "$fixture/port")"
GITHUB_SHA=new bash src/infrastructure/repo/scripts/ci/promote-website.sh
test "$(curl --fail --silent "$WEBSITE_URL/version.txt")" = new
printf broken > "$fixture/source/version.txt"
rm "$fixture/source/privacy"
if GITHUB_SHA=broken bash src/infrastructure/repo/scripts/ci/promote-website.sh; then
  echo 'Website with a failing required route was incorrectly accepted' >&2
  exit 1
fi
test "$(curl --fail --silent "$WEBSITE_URL/version.txt")" = new
curl --fail --silent "$WEBSITE_URL/privacy" >/dev/null
echo 'Real HTTP website promotion and rollback passed.'
