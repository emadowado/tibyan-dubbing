#!/usr/bin/env bash
# Render start: migrate, seed example data if empty, create the first admin from env if missing, serve.
set -euo pipefail
cd "$(dirname "$0")"
alembic upgrade head
python -m app.seed || true  # exits non-zero when content already exists
# Example dashboard rows only when explicitly enabled. The dubbing dashboards stay on real events otherwise.
if [ "${DEMO_DATA_ENABLED:-}" = "true" ]; then
  python -m app.admin_cli seed-example-analytics || true
  python -c "from app.db import SessionLocal; from app.dubbing.stats import seed_demo; db=SessionLocal(); seed_demo(db)" || true
fi
# First staff account. TIBYAN_ADMIN_EMAIL is the project name; ADMIN_USERNAME is accepted when it is an email.
# The password is piped on stdin and is never printed.
ADMIN_EMAIL="${TIBYAN_ADMIN_EMAIL:-${ADMIN_USERNAME:-}}"
ADMIN_PW="${TIBYAN_ADMIN_PASSWORD:-${ADMIN_PASSWORD:-}}"
if [ -n "$ADMIN_EMAIL" ] && [ -n "$ADMIN_PW" ]; then
  case "$ADMIN_EMAIL" in
    *@*) printf '%s\n' "$ADMIN_PW" | python -m app.admin_cli create-admin --email "$ADMIN_EMAIL" || true ;;
    *) echo "first admin skipped: the username must be an email address" ;;
  esac
fi
unset ADMIN_PW
exec uvicorn app.main:app --host 0.0.0.0 --port "${PORT:-8000}" --proxy-headers --forwarded-allow-ips='*'
