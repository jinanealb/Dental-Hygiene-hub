#!/bin/sh
# Download the server program GitHub built for the current commit and put it live (keeps the old one as chairside.prev).
# Usage: scripts/fetch-server.sh [--no-install]   (needs `gh` logged in)
set -e
cd "$(dirname "$0")/.."
sha=$(git rev-parse HEAD)
# newest server build at or before this commit (commits that don't touch server/ have no build of their own)
runs=$(gh api "repos/{owner}/{repo}/actions/runs?per_page=100" -q '.workflow_runs[] | select(.name=="Build server") | "\(.head_sha) \(.id) \(.status) \(.conclusion)"')
run=""
for c in $(git rev-list -n 30 "$sha"); do
  run=$(echo "$runs" | awk -v c="$c" '$1==c {print $2, $3, $4; exit}')
  [ -n "$run" ] && break
  git diff --quiet "$c^" "$c" -- server .github/workflows/server.yml 2>/dev/null || { echo "Commit $c changed the server but has no GitHub build (pushed?)"; exit 1; }
done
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
