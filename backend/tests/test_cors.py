import os
os.environ.setdefault("DATABASE_URL", "sqlite:///./test_pytest_cors.db")
os.environ.setdefault("SECRET_KEY", "test-secret-cors")
os.environ.setdefault("FIRST_SUPERUSER_EMAIL", "admin5@test.local")
os.environ.setdefault("FIRST_SUPERUSER_PASSWORD", "ChangeMe123!")
from fastapi.testclient import TestClient


def test_cors_allowlist_for_production_and_local_origins():
    try: os.remove("test_pytest_cors.db")
    except FileNotFoundError: pass
    from app.main import app
    with TestClient(app) as client:
        # Browser preflight from the deployed Vercel frontend must be allowed,
        # including the production origin, localhost dev, and Vercel previews.
        for origin in [
            "https://rising-innovators.vercel.app",
            "http://localhost:3000",
            "https://rising-innovators-git-feature-rising-willys-projects.vercel.app",
        ]:
            r = client.options(
                "/api/v1/auth/register",
                headers={
                    "Origin": origin,
                    "Access-Control-Request-Method": "POST",
                    "Access-Control-Request-Headers": "content-type,authorization",
                },
            )
            assert r.status_code == 200, (origin, r.status_code, r.text)
            assert r.headers.get("access-control-allow-origin") == origin, origin

        # A simple cross-origin request from the deployed frontend echoes ACAO.
        r = client.get("/health", headers={"Origin": "https://rising-innovators.vercel.app"})
        assert r.status_code == 200
        assert r.headers.get("access-control-allow-origin") == "https://rising-innovators.vercel.app"

        # Unrelated origins are still rejected (no ACAO header reflected).
        r = client.options(
            "/api/v1/auth/register",
            headers={
                "Origin": "https://evil.example.com",
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "content-type",
            },
        )
        assert r.status_code == 400
        assert r.headers.get("access-control-allow-origin") != "https://evil.example.com"
