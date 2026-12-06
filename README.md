# تبيان (Tibyan)

Arabic-first platform for lectures from the Two Holy Mosques, plus live translation and dubbing.

## Run locally in 3 commands

```bash
npm install && npm --prefix web install
cd server && python -m venv .venv && .venv/bin/python -m pip install -r requirements.txt && .venv/bin/python -m alembic upgrade head
cd .. && npm run dev
```

Open http://localhost:5173/watch . Paste a lesson link or Arabic text, pick a language. Staff tools are at http://localhost:5173/admin after:

```bash
cd server && printf '%s\n' 'choose-a-long-password' | .venv/bin/python -m app.admin_cli create-admin --email you@example.test
```

No API key is required. Dubbing uses edge-tts. Translation uses deep-translator unless `GROQ_API_KEY` is set (Whisper + the chat model). See `docs/DUBBING.md` and `docs/DASHBOARDS.md`.

The free web service is `tibyan-dubbing` (`render.yaml`, Docker). Without `DATABASE_URL` it uses SQLite under `DATA_DIR` and the file is wiped on redeploy.

## Layout
- `legacy/` — the old single-file app (reference only, not served)
- `web/` — Vite + React 18 + TypeScript + Tailwind 3 + React Router (RTL)
- `server/` — FastAPI + SQLAlchemy 2 + Alembic; serves `web/dist` and `/api/*`

## Dev
```
npm install && npm --prefix web install
cd server && python -m venv .venv && .venv/Scripts/python -m pip install -r requirements.txt   # Linux/mac: .venv/bin/python
cd .. && npm run dev
```
`npm run dev` runs uvicorn (reload, :8000) and Vite (:5173, proxies `/api` to :8000). Open http://localhost:5173.

## Build / run production-style
```
npm --prefix web run build
cd server && .venv/Scripts/python -m uvicorn app.main:app --port 8000
```
uvicorn serves `web/dist` with SPA fallback; unknown `/api/*` returns JSON 404.

Migrations: `cd server && .venv/Scripts/python -m alembic upgrade head`.

## Environment (names only, never commit values; see `.env.example` and `docs/DUBBING.md`)
- `DATABASE_URL` — default `sqlite:///./tibyan.db` (in `server/`); Postgres on Render
- `MAAJEM_PROVIDER` — `openai_compatible` | `dify` | `none` (default). Unset/none → every معاجم turn that needs the model is an honest HTTP 503; greetings, the fatwa referral, refusals, not-found, published «الزبدة» and quizzes still work (they use no model).
- `MAAJEM_API_BASE_URL`, `MAAJEM_API_KEY` (server-only, never logged), `MAAJEM_MODEL` (OpenAI-compatible only)
- `MAAJEM_RATE_LIMIT_PER_HOUR` (default 60 per client), `MAAJEM_TIMEOUT_SECONDS` (default 30)
- `TIBYAN_ENV` — `production` on Render. **Dev/test only:** `MAAJEM_PROVIDER=mock` quotes retrieved segments verbatim so the grounded UI path can be exercised without a key (`MAAJEM_MOCK_DELAY_MS` slows its tokens); it is refused when `TIBYAN_ENV=production`.

معاجم code: `server/app/maajem/` (policy → retrieval → provider → SSE); tests `server/tests/test_maajem.py`.
