from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
import os
import logging
import re

from app.core.config import settings
from app.core.database import SessionLocal, engine, Base
from app.core.bootstrap import bootstrap
from app.api.v1.router import api_router

# Import models so they are registered with Base.metadata
from app import models  # noqa: F401


class _RedactSensitiveQueryFilter(logging.Filter):
    """Redact tokens/secrets from access logs (e.g. websocket ?token=...)."""

    def filter(self, record: logging.LogRecord) -> bool:
        try:
            msg = record.getMessage()
            if "token=" in msg.lower() or "authorization" in msg.lower():
                redacted = re.sub(r'((?:token|access_token|refresh_token)=)[^&\s]+', r'\1[REDACTED]', msg, flags=re.IGNORECASE)
                redacted = re.sub(r'(Authorization[:=]\s*Bearer\s+)[^\s"\']+', r'\1[REDACTED]', redacted, flags=re.IGNORECASE)
                record.msg = redacted
                record.args = ()
        except Exception:
            pass
        return True


logging.getLogger("uvicorn.access").addFilter(_RedactSensitiveQueryFilter())

app = FastAPI(
    title=settings.APP_NAME,
    version="1.0.0",
    openapi_url="/api/v1/openapi.json",
    docs_url="/api/docs",
)

# Origins come from settings.cors_origins_list (CORS_ORIGINS env var +
# FRONTEND_URL) plus the Vercel-preview regex: production
# https://rising-innovators.vercel.app and localhost dev origins only.
# Explicit methods/headers so Authorization/Content-Type preflights
# (OPTIONS) succeed from the deployed frontend; token auth is unchanged
# (Bearer header, no cookies are required by the frontend).
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_origin_regex=settings.cors_origin_regex,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "Accept", "Origin", "X-Requested-With"],
    expose_headers=["Content-Disposition"],
)

# Static uploads
uploads_dir = settings.uploads_dir
os.makedirs(uploads_dir, exist_ok=True)
app.mount("/uploads", StaticFiles(directory=uploads_dir), name="uploads")

app.include_router(api_router, prefix="/api/v1")


@app.on_event("startup")
def on_startup():
    # Create tables if they don't exist (for dev convenience; Alembic is also provided)
    Base.metadata.create_all(bind=engine)
    # Additive-only column migration for existing deployments: create_all never
    # alters existing tables, so add the nullable assignments.category column
    # when missing. Safe/idempotent; never drops or rewrites existing data.
    try:
        from sqlalchemy import inspect, text

        cols = {c["name"] for c in inspect(engine).get_columns("assignments")}
        if "category" not in cols:
            with engine.begin() as conn:
                conn.execute(text("ALTER TABLE assignments ADD COLUMN category VARCHAR(100)"))
            print("[startup] Added assignments.category column")
    except Exception as exc:  # pragma: no cover - startup resilience
        print(f"[startup] Could not ensure assignments.category: {exc}")
    # Ensure private submission storage exists (never exposed by the /uploads mount).
    os.makedirs(settings.private_uploads_dir, exist_ok=True)
    # create_all does not add indexes to already-existing tables, so create any
    # declared indexes idempotently. This is safe to run on every startup.
    for table in Base.metadata.tables.values():
        for index in table.indexes:
            try:
                index.create(bind=engine, checkfirst=True)
            except Exception as exc:  # pragma: no cover - startup resilience
                print(f"[startup] Could not ensure index {index.name}: {exc}")
    db = SessionLocal()
    try:
        bootstrap(db)
    finally:
        db.close()


@app.get("/health")
def health():
    # storage_backend is safe to expose (no credentials) and lets deploys
    # verify cloud storage is actually active in production.
    cloud_configured = bool(settings.s3_bucket_name_resolved) if settings.storage_is_cloud else False
    return {
        "status": "ok",
        "app": settings.APP_NAME,
        "storage_backend": settings.storage_backend_name,
        "storage_cloud_configured": cloud_configured,
    }
