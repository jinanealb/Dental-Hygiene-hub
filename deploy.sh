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
# Card packs (flashcards written in Claude chats), added once by the app (fcPacks in app/cards-ui.js)
if [ -d packs ]; then mkdir -p $LIVE/vendor/packs && cp packs/*.json $LIVE/vendor/packs/ && { [ ! -d packs/img ] || cp -r packs/img $LIVE/vendor/packs/; } && chmod -R a+rX $LIVE/vendor/packs; fi
# Exam scope per class (scope/<CODE>.md): read by the server before Claude writes cards, mock exams or checks a blank page
if [ -d scope ]; then mkdir -p $LIVE/vendor/scope && cp scope/*.md $LIVE/vendor/scope/ && chmod -R a+rX $LIVE/vendor/scope; fi
echo "Live. Refresh the app to see it. (Undo: cp $LIVE/app.html.prev $LIVE/app.html)"
