#!/bin/sh
# Download the server program GitHub built for the current commit and put it live (keeps the old one as chairside.prev).
# Usage: scripts/fetch-server.sh [--no-install]   (needs `gh` logged in)
set -e
cd "$(dirname "$0")/.."
sha=$(git rev-parse HEAD)
run=$(gh run list --workflow server.yml --commit "$sha" --json databaseId,status,conclusion -q '.[0] | "\(.databaseId) \(.status) \(.conclusion)"')
[ -n "$run" ] || { echo "No GitHub build for $sha yet (was server/ changed and pushed?)"; exit 1; }
set -- $run "$@"
id=$1; status=$2; concl=$3; shift 3
if [ "$status" != completed ]; then echo "Waiting for GitHub build $id…"; gh run watch "$id" --exit-status >/dev/null; concl=success; fi
[ "$concl" = success ] || { echo "GitHub build $id failed: gh run view $id --log-failed"; exit 1; }
tmp=$(mktemp -d); gh run download "$id" -n chairside-linux-amd64 -D "$tmp"
chmod 755 "$tmp/chairside"; "$tmp/chairside" -h >/dev/null 2>&1 || true
if [ "$1" = --no-install ]; then mv "$tmp/chairside" server/chairside; echo "Saved server/chairside"; exit 0; fi
cp /opt/chairside/chairside /opt/chairside/chairside.prev
install -m 755 "$tmp/chairside" /opt/chairside/chairside
systemctl restart chairside; sleep 2; systemctl is-active chairside
echo "Live: build $id ($sha)"
