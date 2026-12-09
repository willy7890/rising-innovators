import os
from datetime import datetime, timedelta, timezone

os.environ.setdefault("DATABASE_URL", "sqlite:///./test_pytest2.db")
os.environ.setdefault("SECRET_KEY", "test-secret")
os.environ.setdefault("FIRST_SUPERUSER_EMAIL", "admin2@test.local")
os.environ.setdefault("FIRST_SUPERUSER_PASSWORD", "ChangeMe123!")

from fastapi.testclient import TestClient


def setup_client():
    # isolate db
    try:
        os.remove("test_pytest2.db")
    except FileNotFoundError:
        pass
    from app.main import app
    return TestClient(app)


def login(client, email, password):
    r = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def test_attendance_qr_gps_and_invitations():
    with setup_client() as client:
        ah = login(client, "admin2@test.local", "ChangeMe123!")

        # create two members
        r = client.post("/api/v1/auth/register", json={"full_name": "Member A", "email": "a@test.local", "password": "Password123!"})
        assert r.status_code == 200
        r = client.post("/api/v1/auth/register", json={"full_name": "Member B", "email": "b@test.local", "password": "Password123!"})
        assert r.status_code == 200
        users = client.get("/api/v1/users", headers=ah).json()
        a = [u for u in users if u["email"] == "a@test.local"][0]
        b = [u for u in users if u["email"] == "b@test.local"][0]
        for u in (a, b):
            r = client.patch(f"/api/v1/users/{u['id']}", json={"is_approved": True, "is_verified": True}, headers=ah)
            assert r.status_code == 200
        a_h = login(client, "a@test.local", "Password123!")
        b_h = login(client, "b@test.local", "Password123!")

        # create geo session (Dar es Salaam-ish coords)
        start = (datetime.now(timezone.utc) - timedelta(minutes=5)).isoformat()
        end = (datetime.now(timezone.utc) + timedelta(hours=2)).isoformat()
        r = client.post("/api/v1/attendance/sessions", json={
            "title": "GPS Session", "description": "test", "session_type": "workshop", "location_name": "HQ",
            "latitude": -6.7924, "longitude": 39.2083, "radius_meters": 100,
            "start_time": start, "end_time": end, "attendance_code": "FALLBACK"
        }, headers=ah)
        assert r.status_code == 200, r.text
        s = r.json()
        sid = s["id"]
        assert s["qr_token"]  # generated on create
        qr = s["qr_token"]

        # 9. regenerate QR
        r = client.post(f"/api/v1/attendance/sessions/{sid}/qr/regenerate", headers=ah)
        assert r.status_code == 200
        new_qr = r.json()["qr_token"]
        assert new_qr and new_qr != qr

        # old token should be invalid now
        r = client.get(f"/api/v1/attendance/check-in/resolve?token={qr}", headers=a_h)
        assert r.status_code == 400

        # open session (admin opens, then QR is usable)
        r = client.post(f"/api/v1/attendance/sessions/{sid}/open", headers=ah)
        assert r.status_code == 200

        # resolve new token
        r = client.get(f"/api/v1/attendance/check-in/resolve?token={new_qr}", headers=a_h)
        assert r.status_code == 200
        assert r.json()["session"]["id"] == sid

        # 1. valid QR + GPS check-in success
        r = client.post(f"/api/v1/attendance/sessions/{sid}/check-in", json={
            "qr_token": new_qr, "latitude": -6.7924, "longitude": 39.2083, "accuracy": 20
        }, headers=a_h)
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["status"] in ("present", "late")
        assert body["check_in_method"] == "qr"

        # 2. duplicate check-in rejected
        r = client.post(f"/api/v1/attendance/sessions/{sid}/check-in", json={
            "qr_token": new_qr, "latitude": -6.7924, "longitude": 39.2083, "accuracy": 20
        }, headers=a_h)
        assert r.status_code == 400
        assert r.json()["detail"] == "You have already checked in for this session."

        # 3. different member can check in
        r = client.post(f"/api/v1/attendance/sessions/{sid}/check-in", json={
            "qr_token": new_qr, "latitude": -6.79245, "longitude": 39.20835, "accuracy": 15
        }, headers=b_h)
        assert r.status_code == 200, r.text

        # 5. outside radius
        # create another session for this test
        r = client.post("/api/v1/attendance/sessions", json={
            "title": "Far", "description": "test", "session_type": "workshop", "location_name": "HQ",
            "latitude": -6.7924, "longitude": 39.2083, "radius_meters": 50,
            "start_time": start, "end_time": end, "attendance_code": "FAR123"
        }, headers=ah)
        sid2 = r.json()["id"]
        qr2 = r.json()["qr_token"]
        client.post(f"/api/v1/attendance/sessions/{sid2}/open", headers=ah)
        r = client.post(f"/api/v1/attendance/sessions/{sid2}/check-in", json={
            "qr_token": qr2, "latitude": -6.80, "longitude": 39.21, "accuracy": 10
        }, headers=a_h)
        assert r.status_code == 400
        assert "outside the allowed radius" in r.json()["detail"]

        # 6. GPS denied/unavailable (missing coords) for geo session via QR -> clear error
        r = client.post(f"/api/v1/attendance/sessions/{sid2}/check-in", json={"qr_token": qr2}, headers=a_h)
        assert r.status_code == 400
        assert "Location is required" in r.json()["detail"]

        # 7. inaccurate GPS
        r = client.post(f"/api/v1/attendance/sessions/{sid2}/check-in", json={
            "qr_token": qr2, "latitude": -6.7924, "longitude": 39.2083, "accuracy": 500
        }, headers=a_h)
        assert r.status_code == 400
        assert "accuracy" in r.json()["detail"].lower()

        # 8. session closed
        client.post(f"/api/v1/attendance/sessions/{sid2}/close", headers=ah)
        r = client.post(f"/api/v1/attendance/sessions/{sid2}/check-in", json={
            "qr_token": qr2, "latitude": -6.7924, "longitude": 39.2083, "accuracy": 10
        }, headers=a_h)
        assert r.status_code == 400
        assert "not open" in r.json()["detail"].lower()

        # 4. expired QR
        # manually create an expired session QR scenario by setting expiry in past via regenerate then DB? easier: create session ending in past
        past_start = (datetime.now(timezone.utc) - timedelta(hours=3)).isoformat()
        past_end = (datetime.now(timezone.utc) - timedelta(hours=2)).isoformat()
        r = client.post("/api/v1/attendance/sessions", json={
            "title": "Expired", "description": "test", "session_type": "workshop", "location_name": "HQ",
            "radius_meters": 100, "start_time": past_start, "end_time": past_end, "attendance_code": "EXP"
        }, headers=ah)
        s3 = r.json()
        sid3 = s3["id"]; qr3 = s3["qr_token"]
        client.post(f"/api/v1/attendance/sessions/{sid3}/open", headers=ah)
        r = client.get(f"/api/v1/attendance/check-in/resolve?token={qr3}", headers=a_h)
        assert r.status_code == 400
        assert "expired" in r.json()["detail"].lower()

        # 10. admin adds member invitation
        r = client.post("/api/v1/users/invitations", json={
            "full_name": "Invited User", "email": "invited@test.local", "phone_number": "+255712345678",
            "role": "MEMBER", "department": "Engineering"
        }, headers=ah)
        assert r.status_code == 200, r.text
        inv = r.json()
        assert inv["status"] == "pending"
        assert inv["invite_link"]
        token = inv["invite_link"].split("token=")[1]

        # 12. duplicate email rejected
        r = client.post("/api/v1/users/invitations", json={
            "full_name": "Invited User 2", "email": "invited@test.local", "phone_number": "+255712345679",
            "role": "MEMBER"
        }, headers=ah)
        assert r.status_code == 400

        # 11. invited member creates password and logs in
        r = client.post("/api/v1/auth/accept-invitation", json={"token": token, "new_password": "NewPass123!"})
        assert r.status_code == 200, r.text
        r = client.post("/api/v1/auth/login", json={"email": "invited@test.local", "password": "NewPass123!"})
        assert r.status_code == 200, r.text

        # 13. invitation expiry and revocation
        # create another invite
        r = client.post("/api/v1/users/invitations", json={
            "full_name": "Revoke Me", "email": "revoke@test.local", "phone_number": "0712345670",
            "role": "MEMBER"
        }, headers=ah)
        assert r.status_code == 200, r.text
        inv2 = r.json()
        token2 = inv2["invite_link"].split("token=")[1]
        # revoke
        r = client.post(f"/api/v1/users/invitations/{inv2['id']}/revoke", headers=ah)
        assert r.status_code == 200
        # accept should fail
        r = client.post("/api/v1/auth/accept-invitation", json={"token": token2, "new_password": "NewPass123!"})
        assert r.status_code == 400
        assert "cancelled" in r.json()["detail"].lower()

        # expiry: create invite then expire by manipulating (simulate) - easiest via resend creates new token; we test expired status by creating past-expired directly not exposed.
        # Instead verify expired message by using an already expired invite scenario: set status via resend not possible. We'll accept a practical check:
        # create invitation, then manually expire it through DB using a direct call.
        r = client.post("/api/v1/users/invitations", json={
            "full_name": "Expire Me", "email": "expire@test.local", "phone_number": "+255712345671",
            "role": "MEMBER"
        }, headers=ah)
        inv3 = r.json()
        token3 = inv3["invite_link"].split("token=")[1]
        # expire it directly in DB
        from app.core.database import SessionLocal
        from app.models.user import MemberInvitation
        db = SessionLocal()
        try:
            obj = db.query(MemberInvitation).filter(MemberInvitation.id == inv3["id"]).first()
            obj.expires_at = datetime.now(timezone.utc) - timedelta(hours=1)
            db.commit()
        finally:
            db.close()
        r = client.post("/api/v1/auth/accept-invitation", json={"token": token3, "new_password": "NewPass123!"})
        assert r.status_code == 400
        assert "expired" in r.json()["detail"].lower()

        # disable QR
        r = client.post(f"/api/v1/attendance/sessions/{sid}/qr/disable", headers=ah)
        assert r.status_code == 200
        assert r.json()["qr_token"] is None
        r = client.get(f"/api/v1/attendance/check-in/resolve?token={new_qr}", headers=b_h)
        assert r.status_code == 400
