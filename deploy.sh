#!/usr/bin/env bash
# Build the app from source and put it live on this server. Run from the repo root:  ./deploy.sh
set -euo pipefail
cd "$(dirname "$0")"
python3 app/build.py
if command -v node >/dev/null; then
  node -e "const h=require('fs').readFileSync('app/app.html','utf8');for(const m of h.matchAll(/<script>([\s\S]*?)<\/script>/g))new Function(m[1]);console.log('scripts parse ok')"
fi
LIVE=/opt/chairside
[ -f $LIVE/app.html ] && cp $LIVE/app.html $LIVE/app.html.prev
install -m 644 app/app.html $LIVE/app.html
mkdir -p $LIVE/vendor && cp -r vendor/. $LIVE/vendor/ && chmod -R a+rX $LIVE/vendor
# Explanations (plain-language lecture notes written in Claude chats) are served from /vendor/explain/
if [ -d explain ]; then mkdir -p $LIVE/vendor/explain && cp explain/*.json explain/*.md $LIVE/vendor/explain/ && chmod -R a+rX $LIVE/vendor/explain; fi
echo "Live. Refresh the app to see it. (Undo: cp $LIVE/app.html.prev $LIVE/app.html)"
