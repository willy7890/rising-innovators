import os, io
os.environ.setdefault("DATABASE_URL", "sqlite:///./test_pytest_msg_edit.db")
os.environ.setdefault("SECRET_KEY", "test-secret-msg-edit")
os.environ.setdefault("FIRST_SUPERUSER_EMAIL", "admin@test.local")
os.environ.setdefault("FIRST_SUPERUSER_PASSWORD", "ChangeMe123!")
from fastapi.testclient import TestClient


def setup():
    try: os.remove("test_pytest_msg_edit.db")
    except FileNotFoundError: pass
    from app.main import app
    return TestClient(app)


def login(c, email, pw="Password123!"):
    r = c.post("/api/v1/auth/login", json={"email": email, "password": pw})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def test_edit_and_delete_own_messages_with_security_and_realtime():
    with setup() as client:
        ah = login(client, "admin@test.local", "ChangeMe123!")
        for name, email in [("Sender A", "ma@test.local"), ("Other B", "mb@test.local"), ("Outsider C", "mc@test.local")]:
            r = client.post("/api/v1/auth/register", json={"full_name": name, "email": email, "password": "Password123!"})
            assert r.status_code == 200, r.text
        users = client.get("/api/v1/users", headers=ah).json()
        by = {u["email"]: u for u in users}
        for u in by.values():
            if u["email"].endswith("@test.local") and "admin@test.local" not in u["email"]:
                client.patch(f"/api/v1/users/{u['id']}", json={"is_approved": True, "is_verified": True}, headers=ah)
        a_h, b_h, c_h = login(client, "ma@test.local"), login(client, "mb@test.local"), login(client, "mc@test.local")
        a, b, c = by["ma@test.local"], by["mb@test.local"], by["mc@test.local"]

        # 1. Send a message
        r = client.post("/api/v1/messages/conversations", json={"type": "direct", "member_ids": [b["id"]]}, headers=a_h)
        assert r.status_code == 200, r.text
        cid = r.json()["id"]
        r = client.post(f"/api/v1/messages/conversations/{cid}/messages", json={"content": "helo wurld"}, headers=a_h)
        assert r.status_code == 200, r.text
        sent = r.json(); mid = sent["id"]
        assert sent["is_edited"] is False

        # 8. Others / non-members / anonymous cannot edit or delete it
        assert client.patch(f"/api/v1/messages/messages/{mid}", json={"content": "hacked by b"}, headers=b_h).status_code == 403
        assert client.delete(f"/api/v1/messages/messages/{mid}", headers=b_h).status_code == 403
        assert client.patch(f"/api/v1/messages/messages/{mid}", json={"content": "hacked by c"}, headers=c_h).status_code == 403
        assert client.delete(f"/api/v1/messages/messages/{mid}", headers=c_h).status_code == 403
        assert client.patch(f"/api/v1/messages/messages/{mid}", json={"content": "anon"}).status_code == 401
        assert client.delete(f"/api/v1/messages/messages/{mid}").status_code == 401
        assert client.patch(f"/api/v1/messages/messages/{mid}", json={"content": "  "}, headers=a_h).status_code == 400
        # failed attempts (incl. a cancelled edit, which never calls the API) leave content intact
        msgs = client.get(f"/api/v1/messages/conversations/{cid}/messages", headers=b_h).json()
        assert [m for m in msgs if m["id"] == mid][0]["content"] == "helo wurld"

        # 2-4. Edit own message: content + Edited indicator fields, created_at preserved
        r = client.patch(f"/api/v1/messages/messages/{mid}", json={"content": "hello world"}, headers=a_h)
        assert r.status_code == 200, r.text
        edited = r.json()
        assert edited["content"] == "hello world" and edited["is_edited"] is True
        assert edited["created_at"] == sent["created_at"], "original timestamp must be preserved"
        assert edited["updated_at"] and edited["updated_at"] >= sent["updated_at"]
        msgs = client.get(f"/api/v1/messages/conversations/{cid}/messages", headers=b_h).json()
        seen = [m for m in msgs if m["id"] == mid][0]
        assert seen["content"] == "hello world" and seen["is_edited"] is True

        # realtime: second participant receives message_edited / message_deleted live
        r = client.post(f"/api/v1/messages/conversations/{cid}/messages", json={"content": "second msg"}, headers=a_h)
        mid2 = r.json()["id"]
        tok_b = b_h["Authorization"].split()[1]
        with client.websocket_connect(f"/api/v1/messages/ws?token={tok_b}") as ws:
            assert ws.receive_json()["type"] == "unread_counts"  # initial sync on connect
            r = client.patch(f"/api/v1/messages/messages/{mid2}", json={"content": "second msg edited"}, headers=a_h)
            assert r.status_code == 200, r.text
            ev = ws.receive_json()
            assert ev["type"] == "message_edited" and ev["message"]["id"] == mid2
            assert ev["message"]["content"] == "second msg edited" and ev["message"]["is_edited"] is True
            r = client.delete(f"/api/v1/messages/messages/{mid2}", headers=a_h)
            assert r.status_code == 200, r.text
            ev = ws.receive_json()
            assert ev["type"] == "message_deleted" and ev["message_id"] == mid2

        # media preserved, then deleted media is no longer downloadable by anyone
        png = b"\x89PNG\r\n\x1a\n" + b"0" * 100
        r = client.post("/api/v1/messages/attachments/upload", data={"conversation_id": cid},
                        files={"file": ("pic.png", io.BytesIO(png), "image/png")}, headers=a_h)
        assert r.status_code == 200, r.text
        att = r.json()
        r = client.post(f"/api/v1/messages/conversations/{cid}/messages",
                        json={"content": "look", "message_type": "image", "attachment_ids": [att["id"]]}, headers=a_h)
        assert r.status_code == 200, r.text
        img_mid = r.json()["id"]
        assert client.get(f"/api/v1/messages/attachments/{att['id']}/download", headers=b_h).status_code == 200

        # 6-7. Delete own messages; other participant can no longer retrieve the bodies/media
        assert client.delete(f"/api/v1/messages/messages/{img_mid}", headers=a_h).status_code == 200
        assert client.get(f"/api/v1/messages/attachments/{att['id']}/download", headers=b_h).status_code == 404
        assert client.delete(f"/api/v1/messages/messages/{mid}", headers=a_h).status_code == 200
        msgs = client.get(f"/api/v1/messages/conversations/{cid}/messages", headers=b_h).json()
        for deleted_id, original in [(mid, "hello world"), (img_mid, "look")]:
            tomb = [m for m in msgs if m["id"] == deleted_id]
            if tomb:
                assert tomb[0]["is_deleted"] is True
                assert original not in tomb[0]["content"] and tomb[0]["attachments"] == []
        assert all("hello world" not in m["content"] for m in msgs)
        hits = client.get(f"/api/v1/messages/conversations/{cid}/messages?q=hello", headers=b_h).json()
        assert all(m["id"] != mid for m in hits)
        # cannot edit a deleted message
        assert client.patch(f"/api/v1/messages/messages/{mid}", json={"content": "again"}, headers=a_h).status_code == 400

        # group permissions: admins cannot edit/delete others' messages;
        # a removed member can no longer edit/delete even their own
        r = client.post("/api/v1/messages/conversations",
                        json={"type": "group", "title": "Edit Group", "member_ids": [b["id"], c["id"]]}, headers=a_h)
        assert r.status_code == 200, r.text
        gid = r.json()["id"]
        r = client.post(f"/api/v1/messages/conversations/{gid}/messages", json={"content": "group hi"}, headers=a_h)
        gmid = r.json()["id"]
        r = client.patch(f"/api/v1/messages/conversations/{gid}/members/{b['id']}",
                         json={"is_admin": True}, headers=a_h)
        assert r.status_code == 200, r.text
        assert client.patch(f"/api/v1/messages/messages/{gmid}", json={"content": "admin hack"}, headers=b_h).status_code == 403
        assert client.delete(f"/api/v1/messages/messages/{gmid}", headers=b_h).status_code == 403
        r = client.post(f"/api/v1/messages/conversations/{gid}/messages", json={"content": "b own"}, headers=b_h)
        bmid = r.json()["id"]
        r = client.delete(f"/api/v1/messages/conversations/{gid}/members/{b['id']}", headers=a_h)
        assert r.status_code == 200, r.text
        assert client.patch(f"/api/v1/messages/messages/{bmid}", json={"content": "removed edit"}, headers=b_h).status_code == 403
        assert client.delete(f"/api/v1/messages/messages/{bmid}", headers=b_h).status_code == 403
        msgs = client.get(f"/api/v1/messages/conversations/{gid}/messages", headers=a_h).json()
        assert [m for m in msgs if m["id"] == gmid][0]["content"] == "group hi"
