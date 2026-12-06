#!/usr/bin/env bash
cd "$(dirname "$0")"
[ -f .env ] || cp .env.example .env
echo "GAMEHUB: http://localhost:${PORT:-3000}"
exec node --disable-warning=ExperimentalWarning server.js
