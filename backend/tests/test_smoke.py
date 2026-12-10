import os
import importlib

# Configure test env before importing app
os.environ.setdefault("DATABASE_URL", "sqlite:///./test_pytest.db")
os.environ.setdefault("SECRET_KEY", "test-secret")
os.environ.setdefault("FIRST_SUPERUSER_EMAIL", "admin@test.local")
os.environ.setdefault("FIRST_SUPERUSER_PASSWORD", "ChangeMe123!")

from fastapi.testclient import TestClient


def test_core_workflow():
    # Reload settings-dependent modules for clean test run
    from app.core.config import settings  # noqa: F401
    from app.main import app

    with TestClient(app) as client:
        r = client.get("/health")
        assert r.status_code == 200

        # Admin login
        r = client.post("/api/v1/auth/login", json={"email": "admin@test.local", "password": "ChangeMe123!"})
        assert r.status_code == 200
        admin = r.json()
        ah = {"Authorization": f"Bearer {admin['access_token']}"}

        # Register member
        r = client.post("/api/v1/auth/register", json={"full_name": "Member One", "email": "m1@test.local", "password": "Password123!"})
        assert r.status_code == 200

        # Approve member
        users = client.get("/api/v1/users", headers=ah).json()
        member = [u for u in users if u["email"] == "m1@test.local"][0]
        r = client.patch(f"/api/v1/users/{member['id']}", json={"is_approved": True, "is_verified": True}, headers=ah)
        assert r.status_code == 200

        # Member login
        r = client.post("/api/v1/auth/login", json={"email": "m1@test.local", "password": "Password123!"})
        assert r.status_code == 200
        mh = {"Authorization": f"Bearer {r.json()['access_token']}"}

        # Create/open session
        r = client.post("/api/v1/attendance/sessions", json={
            "title": "Kickoff", "description": "s", "session_type": "workshop", "location_name": "HQ",
            "latitude": 0.0, "longitude": 0.0, "radius_meters": 1000,
            "start_time": "2026-01-01T00:00:00Z", "end_time": "2027-01-01T00:00:00Z", "attendance_code": "CODE123"
        }, headers=ah)
        assert r.status_code == 200
        sid = r.json()["id"]
        r = client.post(f"/api/v1/attendance/sessions/{sid}/open", headers=ah)
        assert r.status_code == 200

        # Check-in
        r = client.post(f"/api/v1/attendance/sessions/{sid}/check-in", json={"attendance_code": "CODE123"}, headers=mh)
        assert r.status_code == 200

        # Assignment + submission + review
        r = client.post("/api/v1/assignments/", json={"title": "A1", "description": "d", "instructions": "i", "max_score": 100, "priority": "high", "status": "published", "target_type": "all", "criteria": []}, headers=ah)
        assert r.status_code == 200
        aid = r.json()["id"]
        r = client.post(f"/api/v1/assignments/{aid}/submissions", json={"description": "done", "github_url": "https://github.com/example/repo", "status": "submitted"}, headers=mh)
        assert r.status_code == 200
        sub_id = r.json()["id"]
        r = client.post(f"/api/v1/assignments/submissions/{sub_id}/review", json={"status": "approved", "score": 90, "feedback": "ok", "scores": []}, headers=ah)
        assert r.status_code == 200
        assert r.json()["status"] == "accepted"  # canonical status (approved is a legacy alias)

        # Project
        r = client.post("/api/v1/projects/", json={"name": "Proj", "description": "d", "visibility": "public", "status": "active"}, headers=mh)
        assert r.status_code == 200

        # Avatar: invalid type
        r = client.post("/api/v1/users/me/avatar", headers=mh, files={"file": ("bad.txt", b"hello", "text/plain")})
        assert r.status_code == 400

        # Avatar: oversized (>5MB)
        big = b"a" * (5 * 1024 * 1024 + 1)
        r = client.post("/api/v1/users/me/avatar", headers=mh, files={"file": ("big.png", big, "image/png")})
        assert r.status_code == 400

        # Avatar: valid upload
        # minimal valid-ish PNG header bytes are not required by our validator (it checks ext/content-type/size), so use png bytes
        png_bytes = b"\x89PNG\r\n\x1a\n" + b"0" * 100
        r = client.post("/api/v1/users/me/avatar", headers=mh, files={"file": ("pic.png", png_bytes, "image/png")})
        assert r.status_code == 200
        assert r.json()["avatar_url"]

        # Avatar: replace
        r = client.post("/api/v1/users/me/avatar", headers=mh, files={"file": ("pic2.webp", b"RIFF" + b"\x00\x00\x00\x00WEBP" + b"0" * 120, "image/webp")})
        assert r.status_code == 200
        assert r.json()["avatar_url"].endswith(".webp")

        # Avatar: member cannot delete someone else's avatar (no endpoint exists; admin can)
        r = client.delete(f"/api/v1/users/{member['id']}/avatar", headers=mh)
        assert r.status_code == 403

        # Avatar: admin moderation delete
        r = client.delete(f"/api/v1/users/{member['id']}/avatar", headers=ah)
        assert r.status_code == 200
        assert r.json()["avatar_url"] is None

        # Avatar: self remove
        # re-upload then remove
        r = client.post("/api/v1/users/me/avatar", headers=mh, files={"file": ("pic3.jpg", b"\xff\xd8\xff" + b"0" * 100, "image/jpeg")})
        assert r.status_code == 200
        r = client.delete("/api/v1/users/me/avatar", headers=mh)
        assert r.status_code == 200
        assert r.json()["avatar_url"] is None
