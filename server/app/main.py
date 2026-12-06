import base64
import hashlib
import re
from pathlib import Path

from fastapi import Depends, FastAPI, Request
from sqlalchemy.orm import Session
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from . import auth
from .db import get_db
from .admin_api import router as admin_api
from .analytics_api import router as analytics_api
from .api import router as public_api
from .dashboards_api import router as dashboards_api
from .knowledge_api import router as knowledge_api
from .ops_api import router as ops_api
from .switches import public as switches_public
from .events_api import router as events_api
from .maajem.api import router as maajem_api
from .maajem.providers import log_status
from .dubbing.api import admin as dub_admin
from .dubbing.api import router as dub_api

app = FastAPI(title="Tibyan", docs_url=None, redoc_url=None)

DIST = Path(__file__).resolve().parents[2] / "web" / "dist"


@app.api_route("/api/health", methods=["GET", "HEAD"])
def health(db: Session = Depends(get_db)):
    from .dubbing.api import health_body
    return health_body(db)


auth.check_config()  # SESSION_SECRET is required in production


def _inline_script_hashes() -> str:
    """CSP hashes of index.html's inline scripts (the pre-paint theme script), so no 'unsafe-inline' for scripts."""
    index = DIST / "index.html"
    if not index.exists():
        return ""
    bodies = re.findall(r"<script(?![^>]*src=)[^>]*>(.*?)</script>", index.read_text(encoding="utf-8"), re.S)
    return "".join(f" 'sha256-{base64.b64encode(hashlib.sha256(b.encode()).digest()).decode()}'" for b in bodies)


CSP = (
    "default-src 'self'; "
    f"script-src 'self' https://www.youtube.com https://www.youtube-nocookie.com{_inline_script_hashes()}; "
    "style-src 'self' 'unsafe-inline'; "  # React style attributes
    "img-src 'self' data: blob: https:; "
    "media-src 'self' blob: https:; "  # hls.js uses blob: MediaSource URLs
    "font-src 'self' data:; "
    "connect-src 'self'; "
    "worker-src 'self'; "
    "frame-src https://www.youtube.com https://www.youtube-nocookie.com; "
    "object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
)
SECURITY_HEADERS = {
    "Content-Security-Policy": CSP,
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
}


@app.middleware("http")
async def headers(request: Request, call_next):
    response = await call_next(request)
    if request.url.path.startswith("/api/admin"):
        response.headers["Cache-Control"] = "no-store"
    for k, v in SECURITY_HEADERS.items():
        response.headers.setdefault(k, v)
    if auth.is_production():
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    return response


app.include_router(public_api)
app.include_router(events_api)
app.include_router(maajem_api)
app.include_router(analytics_api)  # before admin_api: nothing there matches /analytics, order only for readability
app.include_router(admin_api)
app.include_router(dashboards_api)
app.include_router(ops_api)
app.include_router(knowledge_api)
app.include_router(switches_public)
app.include_router(dub_api)
app.include_router(dub_admin)
log_status()


@app.api_route("/api/{path:path}", methods=["GET", "POST", "PUT", "PATCH", "DELETE"])
def api_not_found(path: str):
    return JSONResponse({"detail": "Not found"}, status_code=404)


if DIST.exists():
    app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")

    @app.api_route("/{path:path}", methods=["GET", "HEAD"])
    def spa(path: str):
        f = (DIST / path).resolve()
        if path and f.is_file() and DIST in f.parents:
            if path == "sw.js":  # the worker must always be revalidated so updates are noticed; scope defaults to /
                return FileResponse(f, media_type="text/javascript", headers={"Cache-Control": "no-cache"})
            if path == "manifest.webmanifest":
                return FileResponse(f, media_type="application/manifest+json", headers={"Cache-Control": "no-cache"})
            return FileResponse(f)
        return FileResponse(DIST / "index.html", headers={"Cache-Control": "no-cache"})
