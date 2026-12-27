#!/bin/sh
# Hearth CRM for macOS and Linux: installs what is missing, starts the CRM and opens it in your browser.
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo ""; echo "  Hearth CRM needs Node.js (version 22.18 or newer)."; echo "  Install it from https://nodejs.org and start this file again."; echo ""; exit 1
fi
if [ ! -d node_modules/fastify ] || [ package-lock.json -nt node_modules/.package-lock.json ]; then
  echo ""; echo "  Installing. This happens once and needs the internet…"; echo ""
  npm ci --no-audit --no-fund || exit 1
fi
exec node scripts/start.mjs --open
