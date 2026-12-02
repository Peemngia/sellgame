#!/usr/bin/env bash
set -e

echo "=========================================="
echo "  GAMEHUB - Auto Setup & Start Server"
echo "=========================================="

if [ ! -f ".env" ]; then
  cp .env.example .env
  # Generate random JWT_SECRET if openssl exists
  if command -v openssl >/dev/null 2>&1; then
    RAND_SECRET=$(openssl rand -hex 32)
    sed -i.bak "s/change_this_to_a_long_random_secret_key/$RAND_SECRET/" .env && rm -f .env.bak
  fi
  echo "[OK] Created .env"
fi

if [ ! -d "node_modules" ]; then
  echo "[..] Installing dependencies..."
  npm install
fi

echo "[OK] Starting server on http://localhost:3000"
npm start
