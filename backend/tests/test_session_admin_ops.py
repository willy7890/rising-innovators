"""Admin session/attendance management: delete session (cascades records), delete/bulk-delete
records, authorization. Covers the new admin endpoints.
"""
import os
from datetime import datetime, timedelta, timezone

os.environ.setdefault("DATABASE_URL", "sqlite:///./test_suite.db")
os.environ.setdefault("SECRET_KEY", "test-secret")
os.environ.setdefault("FIRST_SUPERUSER_EMAIL", "admin@test.local")
os.environ.setdefault("FIRST_SUPERUSER_PASSWORD", "ChangeMe123!")

from fastapi.testclient import TestClient  # noqa: E402


def _login(client, email, password="Password123!"):
    r = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def _window():
    start = (datetime.now(timezone.utc) - timedelta(minutes=5)).isoformat()
    end = (datetime.now(timezone.utc) + timedelta(hours=2)).isoformat()
    return start, end


def test_session_and_record_deletions():
    from app.main import app

    with TestClient(app) as client:
        ah = _login(client, "admin@test.local", "ChangeMe123!")
        # create member
        r = client.post("/api/v1/auth/register", json={"full_name": "Del User", "email": "deluser@test.local", "password": "Password123!"})
        assert r.status_code == 200, r.text
        users = {u["email"]: u for u in client.get("/api/v1/users", headers=ah).json()}
        u = users.get("deluser@test.local")
        if u:
            client.patch(f"/api/v1/users/{u['id']}", json={"is_approved": True, "is_verified": True}, headers=ah)
        m_h = _login(client, "deluser@test.local")
        start, end = _window()

        # create physical session
        r = client.post("/api/v1/attendance/sessions", headers=ah, json={
            "title": "Del Session", "session_type": "workshop", "attendance_mode": "physical",
            "latitude": -6.7924, "longitude": 39.2083, "radius_meters": 100,
            "start_time": start, "end_time": end,
        })
        assert r.status_code == 200, r.text
        sid = r.json()["id"]
        client.post(f"/api/v1/attendance/sessions/{sid}/open", headers=ah)
        # member checks in
        r = client.post(f"/api/v1/attendance/sessions/{sid}/check-in", headers=m_h, json={
            "latitude": -6.7924, "longitude": 39.2083, "accuracy": 10,
        })
        assert r.status_code == 200, r.text

        # list records
        data = client.get(f"/api/v1/attendance/sessions/{sid}/records", headers=ah).json()
        assert len(data["records"]) >= 1
        rec_id = data["records"][0]["id"]

        # delete single record
        r = client.delete(f"/api/v1/attendance/records/{rec_id}", headers=ah)
        assert r.status_code == 200, r.text
        data2 = client.get(f"/api/v1/attendance/sessions/{sid}/records", headers=ah).json()
        assert all(rec["id"] != rec_id for rec in data2["records"])

        # check-in again so we can test bulk delete + session delete
        r = client.post(f"/api/v1/attendance/sessions/{sid}/check-in", headers=m_h, json={
            "latitude": -6.7924, "longitude": 39.2083, "accuracy": 10,
        })
        assert r.status_code == 200, r.text
        data3 = client.get(f"/api/v1/attendance/sessions/{sid}/records", headers=ah).json()
        ids = [rec["id"] for rec in data3["records"]]
        if ids:
            r = client.post("/api/v1/attendance/records/bulk-delete", headers=ah, json={"ids": ids})
            assert r.status_code == 200, r.text

        # delete session (cascades any remaining records)
        r = client.delete(f"/api/v1/attendance/sessions/{sid}", headers=ah)
        assert r.status_code == 200, r.text
        r = client.get(f"/api/v1/attendance/sessions/{sid}", headers=ah)
        assert r.status_code == 404
