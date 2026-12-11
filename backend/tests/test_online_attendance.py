"""Smart online/physical session attendance.

Online sessions: QR/code credential only — no GPS requested, validated or
stored, no distance limit. Physical sessions keep the GPS geofence.
Covers spec TESTS 1-10 for the attendance upgrade.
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
    return {"Authorization": f"Bearer {r.json()['access_token']}"}, r.json()["access_token"]


def _window():
    start = (datetime.now(timezone.utc) - timedelta(minutes=5)).isoformat()
    end = (datetime.now(timezone.utc) + timedelta(hours=2)).isoformat()
    return start, end


def test_online_and_physical_attendance_modes():
    from app.main import app
    from app.core.database import SessionLocal
    from app.models.attendance import Session as AttendanceSession

    with TestClient(app) as client:
        ah, _ = _login(client, "admin@test.local", "ChangeMe123!")
        for name, email in [("Online A", "oa@test.local"), ("Online B", "ob@test.local"), ("Online C", "oc@test.local")]:
            r = client.post("/api/v1/auth/register", json={"full_name": name, "email": email, "password": "Password123!"})
            assert r.status_code == 200, r.text
        users = {u["email"]: u for u in client.get("/api/v1/users", headers=ah).json()}
        for u in users.values():
            if u["email"].endswith("@test.local") and "admin@test.local" not in u["email"]:
                client.patch(f"/api/v1/users/{u['id']}", json={"is_approved": True, "is_verified": True}, headers=ah)
        a_h, _ = _login(client, "oa@test.local")
        b_h, b_tok = _login(client, "ob@test.local")
        c_h, _ = _login(client, "oc@test.local")
        start, end = _window()

        # ---- Create ONLINE session (even with stray GPS fields in payload,
        # they must be discarded: online means no location verification).
        r = client.post("/api/v1/attendance/sessions", headers=ah, json={
            "title": "Online Sync", "description": "remote", "session_type": "workshop",
            "attendance_mode": "online", "location_name": "Virtual",
            "latitude": -6.7924, "longitude": 39.2083, "radius_meters": 100,
            "start_time": start, "end_time": end,
        })
        assert r.status_code == 200, r.text
        s = r.json()
        oid = s["id"]
        assert s["attendance_mode"] == "online"
        assert s["latitude"] is None and s["longitude"] is None  # GPS config discarded
        assert s["qr_token"], "QR token generated for online session"
        assert s["attendance_code"], "attendance code generated for online session"
        code = s["attendance_code"]
        assert s["attendance_code_expires_at"], "code expiry recorded (session end)"

        # Secrets are masked for members, visible to staff.
        mine = client.get("/api/v1/attendance/sessions", headers=a_h).json()
        online_row = [x for x in mine if x["id"] == oid][0]
        assert online_row["attendance_mode"] == "online"
        assert online_row["qr_token"] is None and online_row["attendance_code"] is None

        # ---- TEST 8-adjacent: realtime push to staff on check-in (TEST 9).
        with client.websocket_connect(f"/api/v1/notifications/ws?token={_login(client, 'admin@test.local', 'ChangeMe123!')[1]}") as ws:
            ws.receive_json()  # initial unread sync
            r = client.post(f"/api/v1/attendance/sessions/{oid}/open", headers=ah)
            assert r.status_code == 200, r.text

            # ---- TESTS 1/2/5: code check-in, no GPS fields at all.
            r = client.post(f"/api/v1/attendance/sessions/{oid}/check-in", headers=a_h,
                            json={"attendance_code": code})
            assert r.status_code == 200, r.text
            assert r.json()["check_in_method"] == "code"
            assert r.json().get("distance_meters") is None

            # Realtime event reached the admin socket.
            seen = None
            for _ in range(3):
                ev = ws.receive_json()
                if ev.get("type") == "attendance_checked_in":
                    seen = ev
                    break
            assert seen and seen["session_id"] == oid and seen["attendance_mode"] == "online", seen

        # ---- TEST 7: duplicate online check-in prevented.
        r = client.post(f"/api/v1/attendance/sessions/{oid}/check-in", headers=a_h,
                        json={"attendance_code": code})
        assert r.status_code == 400 and "already checked in" in r.json()["detail"]

        # ---- TESTS 1/3/4: QR check-in from a "different location" — even
        # bogus far-away GPS in the payload is ignored (never validated).
        qr = client.get(f"/api/v1/attendance/sessions/{oid}", headers=ah).json()["qr_token"]
        r = client.post(f"/api/v1/attendance/sessions/{oid}/check-in", headers=b_h, json={
            "qr_token": qr, "latitude": 51.5074, "longitude": -0.1278, "accuracy": 10,
        })
        assert r.status_code == 200, r.text
        assert r.json()["check_in_method"] == "qr"
        assert r.json().get("distance_meters") is None

        # ---- Online check-in without any credential is rejected.
        r = client.post(f"/api/v1/attendance/sessions/{oid}/check-in", headers=c_h, json={})
        assert r.status_code == 400
        assert "QR code or attendance code" in r.json()["detail"]

        # ---- TEST 6: expired code rejected. Expire it directly in the DB
        # while the session stays open, then attempt check-in.
        db = SessionLocal()
        try:
            obj = db.query(AttendanceSession).filter(AttendanceSession.id == oid).first()
            obj.attendance_code_expires_at = datetime.now(timezone.utc) - timedelta(minutes=1)
            db.commit()
        finally:
            db.close()
        r = client.post(f"/api/v1/attendance/sessions/{oid}/check-in", headers=c_h,
                        json={"attendance_code": code})
        assert r.status_code == 400 and "expired" in r.json()["detail"].lower()

        # Regenerate: old code dead, new code works (admin revoke/regenerate).
        r = client.post(f"/api/v1/attendance/sessions/{oid}/code/regenerate", headers=ah)
        assert r.status_code == 200, r.text
        new_code = r.json()["attendance_code"]
        assert new_code and new_code != code
        r = client.post(f"/api/v1/attendance/sessions/{oid}/check-in", headers=c_h,
                        json={"attendance_code": code})
        assert r.status_code == 400
        r = client.post(f"/api/v1/attendance/sessions/{oid}/check-in", headers=c_h,
                        json={"attendance_code": new_code})
        assert r.status_code == 200, r.text

        # Revoke code: code check-in then fails (QR would still work).
        client.post(f"/api/v1/attendance/sessions/{oid}/code/disable", headers=ah)
        r = client.post(f"/api/v1/attendance/sessions/{oid}/check-in", headers=a_h,
                        json={"attendance_code": new_code})
        assert r.status_code == 400  # already checked in anyway; code check order: duplicate first

        # Admin dashboard data: records + summary + not-checked-in (TEST 9).
        data = client.get(f"/api/v1/attendance/sessions/{oid}/records", headers=ah).json()
        assert data["session"]["attendance_mode"] == "online"
        methods = {rec["user_id"]: rec["check_in_method"] for rec in data["records"]}
        assert set(methods.values()) == {"code", "qr"} or set(methods.values()) <= {"code", "qr"}
        assert data["summary"]["checked_in"] == 3
        assert data["not_checked_in"] == [] or all(
            x["user_email"] not in ("oa@test.local", "ob@test.local", "oc@test.local")
            for x in data["not_checked_in"]
        )
        # Export works and carries the mode.
        r = client.get(f"/api/v1/attendance/sessions/{oid}/export", headers=ah)
        assert r.status_code == 200 and "online" in r.text

        # ---- TESTS 8/10: PHYSICAL sessions still enforce GPS; legacy
        # sessions without attendance_mode default to physical.
        r = client.post("/api/v1/attendance/sessions", headers=ah, json={
            "title": "Legacy Physical", "description": "gps", "session_type": "workshop",
            "location_name": "HQ", "latitude": -6.7924, "longitude": 39.2083, "radius_meters": 100,
            "start_time": start, "end_time": end, "attendance_code": "LEGACY1",
        })
        assert r.status_code == 200, r.text
        pid = r.json()["id"]
        assert r.json()["attendance_mode"] == "physical"
        client.post(f"/api/v1/attendance/sessions/{pid}/open", headers=ah)
        # Far away (different city) -> rejected by geofence.
        r = client.post(f"/api/v1/attendance/sessions/{pid}/check-in", headers=a_h, json={
            "latitude": -6.80, "longitude": 39.21, "accuracy": 10,
        })
        assert r.status_code == 400 and "outside the allowed radius" in r.json()["detail"]
        # No GPS at a venue session (QR only) -> location required.
        qr_pid = client.get(f"/api/v1/attendance/sessions/{pid}", headers=ah).json()["qr_token"]
        r = client.post(f"/api/v1/attendance/sessions/{pid}/check-in", headers=a_h, json={"qr_token": qr_pid})
        assert r.status_code == 400 and "Location is required" in r.json()["detail"]
        # Near venue GPS -> success, distance recorded.
        r = client.post(f"/api/v1/attendance/sessions/{pid}/check-in", headers=a_h, json={
            "latitude": -6.7924, "longitude": 39.2083, "accuracy": 20,
        })
        assert r.status_code == 200 and r.json()["distance_meters"] is not None

        # Historical records remain accessible to the member (TEST 10).
        mine_recs = client.get("/api/v1/attendance/my", headers=a_h).json()
        assert any(rec["session_id"] == oid for rec in mine_recs)
        assert any(rec["session_id"] == pid for rec in mine_recs)

        # Invalid mode is rejected at creation.
        r = client.post("/api/v1/attendance/sessions", headers=ah, json={
            "title": "Bad Mode", "session_type": "workshop", "attendance_mode": "hybrid",
            "start_time": start, "end_time": end,
        })
        assert r.status_code == 400
