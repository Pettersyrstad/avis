#!/bin/bash
set -e
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v npm >/dev/null; then
  echo "Installer Node.js 24 LTS og åpne filen på nytt."
  read -r -p "Trykk Enter for å avslutte."
  exit 1
fi
npm ci
( for i in {1..60}; do
    if curl -fsS http://localhost:5176/api/news >/dev/null 2>&1; then open http://localhost:5176/; break; fi
    sleep 1
  done ) &
npm start