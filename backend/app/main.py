from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
import os

from app.core.config import settings
from app.core.database import SessionLocal, engine, Base
from app.core.bootstrap import bootstrap
from app.api.v1.router import api_router

# Import models so they are registered with Base.metadata
from app import models  # noqa: F401

app = FastAPI(
    title=settings.APP_NAME,
    version="1.0.0",
    openapi_url="/api/v1/openapi.json",
    docs_url="/api/docs",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_origin_regex=settings.cors_origin_regex,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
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
    return {"status": "ok", "app": settings.APP_NAME}
