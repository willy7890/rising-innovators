from pydantic_settings import BaseSettings, SettingsConfigDict
from typing import List
import os


class Settings(BaseSettings):
    APP_NAME: str = "Rising Innovators Hub"
    APP_ENV: str = "development"
    DEBUG: bool = True
    SECRET_KEY: str = "change-me-in-production"
    FRONTEND_URL: str = "http://localhost:3000"
    BACKEND_URL: str = "http://localhost:8000"

    DATABASE_URL: str = "postgresql+psycopg2://postgres:postgres@localhost:5432/rising_innovators"

    ACCESS_TOKEN_EXPIRE_MINUTES: int = 30
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7
    ALGORITHM: str = "HS256"

    CORS_ORIGINS: str = "http://localhost:3000,http://127.0.0.1:3000,https://rising-innovators.vercel.app"
    # Vercel preview deployments for this project (e.g.
    # https://rising-innovators-git-<branch>-<team>.vercel.app). Set to "" to disable.
    CORS_ORIGIN_REGEX: str = r"https://rising-innovators.*\.vercel\.app"

    # "s3" = permanent cloud object storage (AWS S3 or any S3-compatible
    # store such as Cloudflare R2 / MinIO via S3_ENDPOINT_URL). REQUIRED in
    # production (Render): the local filesystem is ephemeral there, so files
    # saved to ./uploads disappear on redeploy/instance replacement.
    # "local" is for development/tests only.
    STORAGE_BACKEND: str = "local"  # local or s3
    LOCAL_STORAGE_PATH: str = "./uploads"
    # Private files are NOT exposed by the public /uploads static mount. They are
    # only served through authorization-checked API endpoints.
    PRIVATE_STORAGE_PATH: str = "./private_uploads"

    S3_BUCKET: str = ""
    S3_BUCKET_NAME: str = ""  # alias for S3_BUCKET (some deploys use this name)
    S3_REGION: str = "auto"
    S3_ENDPOINT_URL: str = ""  # e.g. https://<account-id>.r2.cloudflarestorage.com for Cloudflare R2
    S3_ACCESS_KEY_ID: str = ""
    S3_SECRET_ACCESS_KEY: str = ""
    S3_PREFIX: str = ""  # optional key prefix inside the bucket, e.g. "rising-innovators/"
    S3_PUBLIC_BASE_URL: str = ""  # optional public base URL (not required if using proxy endpoints)

    @property
    def s3_bucket_name_resolved(self) -> str:
        return (self.S3_BUCKET or self.S3_BUCKET_NAME or "").strip()

    @property
    def storage_backend_name(self) -> str:
        return (self.STORAGE_BACKEND or "local").strip().lower()

    @property
    def storage_is_cloud(self) -> bool:
        return self.storage_backend_name == "s3"

    SMTP_HOST: str = ""
    SMTP_PORT: int = 587
    SMTP_USER: str = ""
    SMTP_PASSWORD: str = ""
    SMTP_FROM: str = "noreply@risinginnovators.local"

    GITHUB_CLIENT_ID: str = ""
    GITHUB_CLIENT_SECRET: str = ""
    GITHUB_REDIRECT_URI: str = "http://localhost:8000/api/v1/repositories/github/callback"

    REDIS_URL: str = "redis://localhost:6379/0"

    FIRST_SUPERUSER_EMAIL: str = "admin@risinginnovators.local"
    FIRST_SUPERUSER_PASSWORD: str = "ChangeMe123!"
    FIRST_SUPERUSER_NAME: str = "System Admin"

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    @property
    def cors_origins_list(self) -> List[str]:
        # Normalize (browsers send Origin without a trailing slash) and always
        # include FRONTEND_URL, so setting that one env var in production is enough.
        origins = [o.strip().rstrip("/") for o in self.CORS_ORIGINS.split(",") if o.strip()]
        frontend = (self.FRONTEND_URL or "").strip().rstrip("/")
        if frontend and frontend not in origins:
            origins.append(frontend)
        return origins

    @property
    def cors_origin_regex(self):
        regex = (self.CORS_ORIGIN_REGEX or "").strip()
        return regex or None

    @property
    def uploads_dir(self) -> str:
        path = self.LOCAL_STORAGE_PATH
        if not os.path.isabs(path):
            # resolve relative to backend directory
            base = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
            path = os.path.join(base, path)
        os.makedirs(path, exist_ok=True)
        return path

    @property
    def private_uploads_dir(self) -> str:
        path = self.PRIVATE_STORAGE_PATH
        if not os.path.isabs(path):
            base = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
            path = os.path.join(base, path)
        os.makedirs(path, exist_ok=True)
        return path


settings = Settings()
