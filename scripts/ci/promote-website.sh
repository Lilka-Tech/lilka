#!/usr/bin/env bash
set -Eeuo pipefail
root="${WEBSITE_ROOT:-/srv/lilka-website}"
source_dir="${WEBSITE_SOURCE:-dist/website}"
base_url="${WEBSITE_URL:-https://lilka.tech}"
: "${GITHUB_SHA:?}"
release="$root/releases/${GITHUB_SHA}-${GITHUB_RUN_ATTEMPT:-1}"
previous="$(readlink "$root/current" || true)"
verify() {
  test "$(curl --fail --silent --show-error "$base_url/version.txt")" = "$GITHUB_SHA"
  for route in / /privacy /terms /retention /contribute /contributors /robots.txt /sitemap.xml; do
    curl --fail --silent --show-error --retry 3 --retry-delay 2 "$base_url$route" > /dev/null
  done
}
rollback() {
  trap - ERR
  if test -n "$previous"; then
    ln -s "$previous" "$root/rollback.next"
    node -e "require('node:fs').renameSync(process.argv[1], process.argv[2])" "$root/rollback.next" "$root/current"
    test "$(readlink "$root/current")" = "$previous"
    curl --fail --silent --show-error "$base_url/" > /dev/null
  else
    rm -f "$root/current"
  fi
  echo 'Website promotion failed and was rolled back.' >&2
  exit 1
}
test "$(cat "$source_dir/version.txt")" = "$GITHUB_SHA"
test -f "$source_dir/index.html"
test -d "$source_dir/assets"
install -d "$release"
cp -a "$source_dir/." "$release/"
trap rollback ERR
ln -s "$release" "$root/current.next"
node -e "require('node:fs').renameSync(process.argv[1], process.argv[2])" "$root/current.next" "$root/current"
verify
trap - ERR
