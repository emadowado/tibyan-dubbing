#!/usr/bin/env bash
# Render start: migrate, seed example data if empty, create the first admin from env if missing, serve.
set -euo pipefail
cd "$(dirname "$0")"
alembic upgrade head
python -m app.seed || true  # exits non-zero when content already exists
python -m app.admin_cli seed-example-analytics || true  # «مثال» dashboard rows; refuses in real production
if [ -n "${TIBYAN_ADMIN_EMAIL:-}" ]; then
  printf '%s\n' "${TIBYAN_ADMIN_PASSWORD:-}" | python -m app.admin_cli create-admin --email "$TIBYAN_ADMIN_EMAIL" || true
fi
exec uvicorn app.main:app --host 0.0.0.0 --port "${PORT:-8000}" --proxy-headers --forwarded-allow-ips='*'
