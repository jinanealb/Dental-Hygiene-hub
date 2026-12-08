#!/bin/sh
# Pull `main` from GitHub and put any changes live. Run every 5 min by chairside-update.timer
# (install: scripts/install-auto-update.sh). Log: journalctl -u chairside-update
#
# Safe by design:
# - does nothing if this repo is on another branch, has uncommitted edits, or has commits not on GitHub
#   (someone is working here: let them finish and push);
# - only fast-forwards, never merges or resets;
# - server/ changed  → scripts/fetch-server.sh (GitHub's build; restarts the server);
#   app files changed → ./deploy.sh (open devices reload). Docs/notes-only commits deploy nothing;
# - remembers what is live (.git/chairside-live-app, .git/chairside-live-server), so a failed step is retried next run.
set -eu
cd "$(dirname "$0")/.."
GIT_DIR=$(git rev-parse --absolute-git-dir)
APP_STATE=$GIT_DIR/chairside-live-app
SRV_STATE=$GIT_DIR/chairside-live-server

exec 9>"$GIT_DIR/chairside-update.lock"
flock -n 9 || { echo "Another update is running"; exit 0; }

branch=$(git symbolic-ref --short -q HEAD || echo "(detached)")
[ "$branch" = main ] || { echo "Skip: repo is on '$branch', not main"; exit 0; }
[ -z "$(git status --porcelain --untracked-files=no)" ] || { echo "Skip: uncommitted changes in the repo"; exit 0; }

git fetch -q origin main
if [ "$(git rev-parse HEAD)" != "$(git rev-parse origin/main)" ]; then
  if git merge-base --is-ancestor HEAD origin/main; then
    echo "Pulling:"; git log --oneline HEAD..origin/main
    git merge -q --ff-only origin/main
  else
    echo "Skip: local main has commits that are not on GitHub (push them first)"; exit 0
  fi
fi

head=$(git rev-parse HEAD)
# First run: what's live now is assumed to be this commit.
[ -s "$APP_STATE" ] || echo "$head" >"$APP_STATE"
[ -s "$SRV_STATE" ] || echo "$head" >"$SRV_STATE"

srv_live=$(cat "$SRV_STATE")
if [ "$srv_live" != "$head" ]; then
  if git diff --name-only "$srv_live" "$head" -- server .github/workflows/server.yml | grep -q .; then
    echo "Server changed: installing GitHub's build"
    if ! scripts/fetch-server.sh; then
      echo "Server update FAILED (will retry next run; app not deployed either)"; exit 1
    fi
  fi
  echo "$head" >"$SRV_STATE"
fi

app_live=$(cat "$APP_STATE")
if [ "$app_live" != "$head" ]; then
  if git diff --name-only "$app_live" "$head" -- app chairside.html semester.template.html sessions.json vendor explain packs scope deploy.sh | grep -q .; then
    echo "App changed: deploying"
    if ! ./deploy.sh; then
      echo "Deploy FAILED (live app unchanged; will retry next run)"; git checkout -q -- app/app.html 2>/dev/null || true; exit 1
    fi
    # deploy.sh rebuilds app/app.html; keep the tree clean so the next run isn't skipped
    git checkout -q -- app/app.html 2>/dev/null || true
  fi
  echo "$head" >"$APP_STATE"
  echo "Live at $(git log -1 --format='%h %s')"
fi
