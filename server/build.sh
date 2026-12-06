#!/usr/bin/env bash
# Render build (run from the repo root): SPA, Python deps, migrations.
set -euo pipefail
cd "$(dirname "$0")/../web"
npm ci
npm run build
cd ../server
pip install -r requirements.txt
alembic upgrade head
