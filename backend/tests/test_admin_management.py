import os

os.environ.setdefault("DATABASE_URL", "sqlite:///./test_admin_mgmt.db")
os.environ.setdefault("SECRET_KEY", "test-secret-admin-mgmt")
os.environ.setdefault("FIRST_SUPERUSER_EMAIL", "super-mgmt@test.local")
os.environ.setdefault("FIRST_SUPERUSER_PASSWORD", "ChangeMe123!")

from fastapi.testclient import TestClient


def _login(client, email, password="Password123!"):
    r = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    # bootstrap superuser uses ChangeMe123!; everyone else Password123!
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def test_admin_user_and_assignment_management():
    try:
        os.remove("test_admin_mgmt.db")
    except FileNotFoundError:
        pass
    from app.main import app

    with TestClient(app) as client:
        # --- actors ---------------------------------------------------------
        super_h = _login(client, "super-mgmt@test.local", "ChangeMe123!")

        for name, email in [("Member One", "m1-mgmt@test.local"), ("Member Two", "m2-mgmt@test.local"), ("Pending Pete", "pending-mgmt@test.local")]:
            r = client.post("/api/v1/auth/register", json={"full_name": name, "email": email, "password": "Password123!"})
            assert r.status_code == 200, r.text

        users = client.get("/api/v1/users", headers=super_h).json()
        by_email = {u["email"]: u for u in users}
        m1, m2, pending = by_email["m1-mgmt@test.local"], by_email["m2-mgmt@test.local"], by_email["pending-mgmt@test.local"]
        for u in (m1, m2):
            r = client.patch(f"/api/v1/users/{u['id']}", json={"is_approved": True, "is_verified": True}, headers=super_h)
            assert r.status_code == 200, r.text

        # A non-super ADMIN created directly in the isolated test DB.
        from app.core.database import SessionLocal
        from app.core.security import get_password_hash
        from app.models.user import Profile, Role, User, UserRole

        db = SessionLocal()
        try:
            admin_role = db.query(Role).filter(Role.name == "ADMIN").first()
            assert admin_role is not None
            admin_user = User(
                email="admin-mgmt@test.local", full_name="Admin Two",
                hashed_password=get_password_hash("Password123!"),
                is_active=True, is_verified=True, is_approved=True,
            )
            db.add(admin_user)
            db.flush()
            db.add(Profile(user_id=admin_user.id))
            db.add(UserRole(user_id=admin_user.id, role_id=admin_role.id))
            db.commit()
        finally:
            db.close()
        admin_h = _login(client, "admin-mgmt@test.local")
        m1_h = _login(client, "m1-mgmt@test.local")

        # --- user editing: email/phone/department + duplicate rollback -----
        r = client.patch(
            f"/api/v1/users/{m1['id']}",
            json={"phone_number": "+255712000001", "department": "Engineering"},
            headers=admin_h,
        )
        assert r.status_code == 200, r.text
        assert r.json()["phone_number"] == "+255712000001"

        r = client.patch(f"/api/v1/users/{m1['id']}", json={"email": "m2-mgmt@test.local"}, headers=super_h)
        assert r.status_code == 400, r.text
        r = client.get(f"/api/v1/users/{m1['id']}", headers=super_h)
        assert r.json()["email"] == "m1-mgmt@test.local"  # unchanged after rejected edit

        # --- user listing: search (name/email/phone), filters, pagination --
        r = client.get("/api/v1/users/admin?q=%2B255712000001", headers=admin_h)
        assert r.status_code == 200, r.text
        assert [u["id"] for u in r.json()["items"]] == [m1["id"]]

        r = client.get("/api/v1/users/admin?status=pending", headers=admin_h)
        assert any(u["id"] == pending["id"] for u in r.json()["items"])

        r = client.get("/api/v1/users/admin?role=MEMBER&page=1&page_size=2", headers=admin_h)
        assert r.status_code == 200 and r.json()["total"] >= 3 and len(r.json()["items"]) == 2

        r = client.get("/api/v1/users/admin", headers=m1_h)
        assert r.status_code == 403  # members cannot use admin listing

        # registration date + activity are exposed
        r = client.get(f"/api/v1/users/{m1['id']}/activity", headers=admin_h)
        assert r.status_code == 200, r.text
        assert r.json()["user"]["created_at"]
        assert r.json()["counts"]["submissions"] == 0

        # --- last-active-super-admin protection ----------------------------
        r = client.patch(f"/api/v1/users/{by_email.get('super-mgmt@test.local', users[0])['id']}", json={"is_active": False}, headers=super_h)
        # self-deactivation is rejected regardless of role counts
        assert r.status_code == 400, r.text

        me = client.get("/api/v1/users/me", headers=super_h).json()
        r = client.patch(f"/api/v1/users/{me['id']}", json={"roles": ["ADMIN"]}, headers=super_h)
        assert r.status_code == 400 and "Super Admin" in r.json()["detail"], r.text

        # --- assignment lifecycle ------------------------------------------
        r = client.post("/api/v1/assignments", json={
            "title": "Published Work", "description": "desc", "instructions": "do it",
            "category": "Coding", "max_score": 100, "status": "published",
            "due_date": "2030-01-01T00:00:00Z",
            "criteria": [{"title": "Quality", "max_points": 50, "weight": 1.0}],
        }, headers=super_h)
        assert r.status_code == 200, r.text
        a1 = r.json()
        assert a1["category"] == "Coding"

        r = client.post(f"/api/v1/assignments/{a1['id']}/submissions", json={
            "description": "my answer", "status": "submitted",
        }, headers=m1_h)
        assert r.status_code == 200, r.text
        sub_id = r.json()["id"]

        r = client.post(f"/api/v1/assignments/submissions/{sub_id}/review", json={
            "status": "accepted", "score": 80, "feedback": "well done",
        }, headers=admin_h)
        assert r.status_code == 200, r.text

        # members cannot edit assignments
        r = client.patch(f"/api/v1/assignments/{a1['id']}", json={"title": "Hacked"}, headers=m1_h)
        assert r.status_code == 403

        # material edit without acknowledgement -> 409, nothing changes
        r = client.patch(f"/api/v1/assignments/{a1['id']}", json={"due_date": "2031-06-01T00:00:00Z"}, headers=admin_h)
        assert r.status_code == 409, r.text
        r = client.get(f"/api/v1/assignments/{a1['id']}", headers=admin_h)
        assert r.json()["due_date"].startswith("2030-01-01")

        # acknowledged edit succeeds; submission + review + criteria preserved
        r = client.patch(f"/api/v1/assignments/{a1['id']}", json={
            "title": "Published Work (v2)", "due_date": "2031-06-01T00:00:00Z",
            "acknowledge_impact": True,
        }, headers=admin_h)
        assert r.status_code == 200, r.text
        assert r.json()["title"] == "Published Work (v2)"
        assert r.json()["due_date"].startswith("2031-06-01")

        r = client.get(f"/api/v1/assignments/submissions/{sub_id}", headers=m1_h)
        assert r.status_code == 200 and r.json()["status"] == "accepted", r.text
        assert r.json()["latest_review"]["score"] == 80

        db = SessionLocal()
        try:
            from app.models.learning import ReviewCriteria, Submission, SubmissionReview

            assert db.query(ReviewCriteria).filter(ReviewCriteria.assignment_id == a1["id"]).count() == 1
            assert db.query(SubmissionReview).filter(SubmissionReview.submission_id == sub_id).count() == 1
        finally:
            db.close()

        # invalid status rejected by validation
        r = client.patch(f"/api/v1/assignments/{a1['id']}", json={"status": "bogus"}, headers=admin_h)
        assert r.status_code == 422

        # impact endpoint drives the delete dialog
        r = client.get(f"/api/v1/assignments/{a1['id']}/impact", headers=admin_h)
        assert r.status_code == 200, r.text
        assert r.json()["submission_count"] == 1 and r.json()["review_count"] == 1
        assert r.json()["can_permanent_delete"] is False

        # permanent delete blocked (even for super admin) while submissions exist
        r = client.post(f"/api/v1/assignments/{a1['id']}/permanent-delete", json={"confirm_title": "Published Work (v2)"}, headers=super_h)
        assert r.status_code == 400, r.text

        # archive: hidden from members, preserved for everyone who owns/staffs it
        r = client.post(f"/api/v1/assignments/{a1['id']}/archive", headers=admin_h)
        assert r.status_code == 200 and r.json()["status"] == "archived", r.text

        member_list = client.get("/api/v1/assignments", headers=m1_h).json()
        assert all(a["id"] != a1["id"] for a in member_list)
        r = client.get(f"/api/v1/assignments/{a1['id']}", headers=m1_h)
        assert r.status_code == 403
        r = client.get(f"/api/v1/assignments/submissions/{sub_id}", headers=m1_h)
        assert r.status_code == 200 and r.json()["status"] == "accepted"  # submission preserved
        r = client.get("/api/v1/assignments/admin/list?status=archived", headers=admin_h)
        assert any(a["id"] == a1["id"] for a in r.json()["items"])

        # restore -> published again
        r = client.post(f"/api/v1/assignments/{a1['id']}/restore", headers=admin_h)
        assert r.status_code == 200 and r.json()["status"] == "published", r.text

        # close -> member can no longer submit
        r = client.post(f"/api/v1/assignments/{a1['id']}/status", json={"status": "closed", "acknowledge_impact": True}, headers=admin_h)
        assert r.status_code == 200 and r.json()["status"] == "closed", r.text
        m2_h = _login(client, "m2-mgmt@test.local")
        r = client.post(f"/api/v1/assignments/{a1['id']}/submissions", json={"description": "late", "status": "submitted"}, headers=m2_h)
        assert r.status_code == 400

        # edit history records who/when/what
        r = client.get(f"/api/v1/assignments/{a1['id']}/history", headers=admin_h)
        assert r.status_code == 200, r.text
        actions = {h["action"] for h in r.json()}
        assert {"created", "updated", "status_changed"} <= actions
        assert all(h["actor_name"] for h in r.json())

        # stats include the new counters
        r = client.get("/api/v1/admin/stats", headers=admin_h)
        assert r.status_code == 200, r.text
        assert r.json()["total_submissions"] >= 1
        assert r.json()["assignments_closed"] >= 1
        assert "inactive_members" in r.json()

        # --- permanent delete: safe only with zero submissions, super only --
        r = client.post("/api/v1/assignments", json={"title": "Disposable", "status": "draft"}, headers=super_h)
        a2 = r.json()
        r = client.post(f"/api/v1/assignments/{a2['id']}/permanent-delete", json={"confirm_title": "Disposable"}, headers=admin_h)
        assert r.status_code == 403  # ADMIN (non-super) cannot permanently delete
        r = client.post(f"/api/v1/assignments/{a2['id']}/permanent-delete", json={"confirm_title": "wrong title"}, headers=super_h)
        assert r.status_code == 400
        r = client.post(f"/api/v1/assignments/{a2['id']}/permanent-delete", json={"confirm_title": "Disposable"}, headers=super_h)
        assert r.status_code == 200, r.text
        r = client.get(f"/api/v1/assignments/{a2['id']}", headers=super_h)
        assert r.status_code == 404

        # --- user soft-delete: super only, records preserved, restorable ----
        r = client.delete(f"/api/v1/users/{m1['id']}", headers=admin_h)
        assert r.status_code == 403
        r = client.delete(f"/api/v1/users/{me['id']}", headers=super_h)
        assert r.status_code == 400  # cannot delete yourself

        r = client.delete(f"/api/v1/users/{m1['id']}", headers=super_h)
        assert r.status_code == 200, r.text
        assert r.json()["preserved_counts"]["submissions"] >= 1

        db = SessionLocal()
        try:
            from app.models.learning import Submission

            assert db.query(Submission).filter(Submission.user_id == m1["id"]).count() >= 1  # preserved
        finally:
            db.close()

        r = client.get("/api/v1/users/admin?q=m1-mgmt", headers=super_h)
        assert r.json()["total"] == 0
        r = client.get("/api/v1/users/admin?status=deleted", headers=super_h)
        assert any(u["id"] == m1["id"] for u in r.json()["items"])

        r = client.post(f"/api/v1/users/{m1['id']}/restore", headers=super_h)
        assert r.status_code == 200 and r.json()["is_active"] is True, r.text
