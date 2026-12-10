import os, io
os.environ.setdefault("DATABASE_URL", "sqlite:///./test_pytest_chat.db")
os.environ.setdefault("SECRET_KEY", "test-secret-chat")
os.environ.setdefault("FIRST_SUPERUSER_EMAIL", "admin@test.local")
os.environ.setdefault("FIRST_SUPERUSER_PASSWORD", "ChangeMe123!")
from fastapi.testclient import TestClient

def setup():
    try: os.remove("test_pytest_chat.db")
    except FileNotFoundError: pass
    from app.main import app
    return TestClient(app)

def login(c, email, pw="Password123!"):
    r = c.post("/api/v1/auth/login", json={"email": email, "password": pw})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}

def test_chat_media_voice_groups_and_notifications():
    with setup() as client:
        ah = login(client, "admin@test.local", "ChangeMe123!")
        for name, email in [("User A","ca@test.local"), ("User B","cb@test.local"), ("User C","cc@test.local")]:
            r = client.post("/api/v1/auth/register", json={"full_name": name, "email": email, "password": "Password123!"})
            assert r.status_code == 200, r.text
        users = client.get("/api/v1/users", headers=ah).json()
        by = {u["email"]: u for u in users}
        for u in by.values():
            if u["email"].endswith("@test.local") and "admin@test.local" not in u["email"]:
                client.patch(f"/api/v1/users/{u['id']}", json={"is_approved": True, "is_verified": True}, headers=ah)
        a_h, b_h, c_h = login(client,"ca@test.local"), login(client,"cb@test.local"), login(client,"cc@test.local")
        a, b, c = by["ca@test.local"], by["cb@test.local"], by["cc@test.local"]

        # direct conversation + text
        r = client.post("/api/v1/messages/conversations", json={"type":"direct","member_ids":[b["id"]]}, headers=a_h)
        assert r.status_code == 200, r.text
        conv = r.json(); cid = conv["id"]

        # image upload + send + download auth
        png = b"\x89PNG\r\n\x1a\n" + b"0"*100
        r = client.post("/api/v1/messages/attachments/upload", data={"conversation_id": cid}, files={"file": ("pic.png", io.BytesIO(png), "image/png")}, headers=a_h)
        assert r.status_code == 200, r.text
        att = r.json(); assert att["kind"] == "image"
        r = client.post(f"/api/v1/messages/conversations/{cid}/messages", json={"content":"look","message_type":"image","attachment_ids":[att["id"]]}, headers=a_h)
        assert r.status_code == 200, r.text; mid = r.json()["id"]
        assert r.json()["attachments"] and r.json()["attachments"][0]["id"] == att["id"]
        r = client.get(f"/api/v1/messages/attachments/{att['id']}/download", headers=b_h)
        assert r.status_code == 200 and r.content[:4] == png[:4]
        # non-member denied
        r = client.get(f"/api/v1/messages/attachments/{att['id']}/download", headers=c_h)
        assert r.status_code == 403
        r = client.post("/api/v1/messages/attachments/upload", data={"conversation_id": cid}, files={"file": ("x.png", io.BytesIO(png), "image/png")}, headers=c_h)
        assert r.status_code == 403
        # media-element auth: ?token= query works without Authorization header; no auth -> 401
        tok_b = b_h["Authorization"].split()[1]
        r = client.get(f"/api/v1/messages/attachments/{att['id']}/download?token={tok_b}")
        assert r.status_code == 200 and r.content[:4] == png[:4], r.text
        r = client.get(f"/api/v1/messages/attachments/{att['id']}/download")
        assert r.status_code == 401
        # bad type rejected
        r = client.post("/api/v1/messages/attachments/upload", data={"conversation_id": cid}, files={"file": ("evil.exe", io.BytesIO(b"MZ"), "application/octet-stream")}, headers=a_h)
        assert r.status_code == 400

        # voice note (audio/webm) upload + send
        r = client.post("/api/v1/messages/attachments/upload", data={"conversation_id": cid}, files={"file": ("voice.webm", io.BytesIO(b"\x1a\x45\xdf\xa3fake"), "audio/webm")}, headers=a_h)
        assert r.status_code == 200, r.text; vatt = r.json()
        r = client.post(f"/api/v1/messages/conversations/{cid}/messages", json={"message_type":"audio","attachment_ids":[vatt["id"]]}, headers=a_h)
        assert r.status_code == 200 and r.json()["message_type"] == "audio", r.text

        # video + document
        r = client.post("/api/v1/messages/attachments/upload", data={"conversation_id": cid}, files={"file": ("clip.mp4", io.BytesIO(b"\x00\x00\x00\x18ftypmp42"), "video/mp4")}, headers=a_h)
        assert r.status_code == 200 and r.json()["kind"] == "video", r.text
        r = client.post("/api/v1/messages/attachments/upload", data={"conversation_id": cid}, files={"file": ("doc.pdf", io.BytesIO(b"%PDF-1.4 fake"), "application/pdf")}, headers=a_h)
        assert r.status_code == 200 and r.json()["kind"] == "document", r.text

        # edit own / delete own / reaction / pin / reply
        r = client.patch(f"/api/v1/messages/messages/{mid}", json={"content":"edited look"}, headers=a_h)
        assert r.status_code == 200 and r.json()["is_edited"] is True, r.text
        r = client.patch(f"/api/v1/messages/messages/{mid}", json={"content":"hack"}, headers=b_h)
        assert r.status_code == 403
        r = client.post(f"/api/v1/messages/messages/{mid}/reactions", json={"emoji":"👍"}, headers=b_h)
        assert r.status_code == 200 and r.json()["reactions"], r.text
        r = client.post(f"/api/v1/messages/messages/{mid}/pin", headers=a_h)
        assert r.status_code == 200 and r.json()["is_pinned"] is True
        r = client.post(f"/api/v1/messages/conversations/{cid}/messages", json={"content":"reply","reply_to_id":mid}, headers=b_h)
        assert r.status_code == 200 and r.json()["reply_to_id"] == mid
        # unread counts: A has 1 unread (B reply)
        convs = client.get("/api/v1/messages/conversations", headers=a_h).json()
        mine = [x for x in convs if x["id"]==cid][0]
        assert mine["unread_count"] >= 1, mine
        # delete own -> tombstone still listed
        r = client.delete(f"/api/v1/messages/messages/{mid}", headers=a_h)
        assert r.status_code == 200
        msgs = client.get(f"/api/v1/messages/conversations/{cid}/messages", headers=b_h).json()
        tomb = [m for m in msgs if m["id"]==mid][0]
        assert tomb["is_deleted"] is True

        # group create, add member, leave
        r = client.post("/api/v1/messages/conversations", json={"type":"group","title":"Dev Group","description":"Backend team","group_avatar_url":"/uploads/general/x.png","member_ids":[c["id"]]}, headers=a_h)
        assert r.status_code == 200 and r.json().get("description") == "Backend team" and r.json().get("group_avatar_url") == "/uploads/general/x.png", r.text
        assert r.status_code == 200, r.text; gid = r.json()["id"]
        r = client.post(f"/api/v1/messages/conversations/{gid}/members", json={"user_ids":[b["id"]]}, headers=a_h)
        assert r.status_code == 200 and len(r.json()["members"]) == 3, r.text
        r = client.post(f"/api/v1/messages/conversations/{gid}/messages", json={"content":"hi group"}, headers=c_h)
        assert r.status_code == 200, r.text
        # announcement counts for a,b
        r = client.post("/api/v1/notifications/announcements", json={"title":"Hello","message":"New announcement","target":"all"}, headers=ah)
        assert r.status_code == 200 and r.json()["count"] >= 3, r.text
        cnt = client.get("/api/v1/notifications/counts", headers=b_h).json()
        assert cnt["by_type"].get("announcement",0) >= 1, cnt
        notifs = client.get("/api/v1/notifications/", headers=b_h).json()
        ann = [n for n in notifs if n["type"]=="announcement"][0]
        r = client.post(f"/api/v1/notifications/{ann['id']}/read", headers=b_h)
        assert r.status_code == 200
        # preferences
        r = client.patch("/api/v1/notifications/preferences", json={"popup_enabled": False, "sound_enabled": True, "show_previews": False}, headers=b_h)
        assert r.status_code == 200 and r.json()["popup_enabled"] is False, r.text
        # member cannot announce
        r = client.post("/api/v1/notifications/announcements", json={"title":"x","message":"y","target":"all"}, headers=b_h)
        assert r.status_code == 403
        # websocket notification connectivity
        token = b_h["Authorization"].split()[1]
        with client.websocket_connect(f"/api/v1/notifications/ws?token={token}") as ws:
            # Initial unread_counts sync frame is sent on connect (reconnect safety).
            assert ws.receive_json()["type"] == "unread_counts"
            ws.send_text("ping"); assert ws.receive_text() == "pong"
        with client.websocket_connect(f"/api/v1/messages/ws?token={token}") as ws:
            assert ws.receive_json()["type"] == "unread_counts"
            ws.send_text(json_ping()); assert ws.receive_json()["type"] == "pong"
        # sidebar pin/favorite/mark-unread (conversations list state)
        r = client.patch(f"/api/v1/messages/conversations/{cid}/members/me", json={"pinned": True, "is_favorite": True}, headers=a_h)
        assert r.status_code == 200 and r.json()["pinned"] is True and r.json()["is_favorite"] is True, r.text
        r = client.patch(f"/api/v1/messages/conversations/{cid}/members/me", json={"mark_unread": True}, headers=a_h)
        assert r.status_code == 200 and r.json()["unread_count"] >= 1, r.text
        # pagination: before cursor returns only older messages
        all_msgs = client.get(f"/api/v1/messages/conversations/{cid}/messages?limit=100", headers=b_h).json()
        if len(all_msgs) >= 2:
            first_ts = all_msgs[0]["created_at"]
            older = client.get(f"/api/v1/messages/conversations/{cid}/messages?before={first_ts}", headers=b_h).json()
            assert all(m["created_at"] < first_ts for m in older)
        # group admin assign by creator
        r = client.patch(f"/api/v1/messages/conversations/{gid}/members/{b['id']}", json={"is_admin": True}, headers=a_h)
        assert r.status_code == 200 and any(m["user_id"]==b["id"] and m["is_admin"] for m in r.json()["members"]), r.text
        # leave group
        r = client.post(f"/api/v1/messages/conversations/{gid}/leave", headers=b_h)
        assert r.status_code == 200

def json_ping():
    import json; return json.dumps({"type":"ping"})
