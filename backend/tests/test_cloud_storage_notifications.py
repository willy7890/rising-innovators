"""Permanent cloud storage + real-time unread notification verification.

Uses an in-memory fake S3 client injected at the storage seam, with
STORAGE_BACKEND=s3, proving uploaded bytes live in the (fake) bucket —
not on local disk — and survive a simulated backend restart (new
TestClient) and re-login. Unread flows cover TESTS 3-7 from the upgrade
spec at the API level; WS push is covered via the notifications socket.
"""
import io
import os

os.environ.setdefault("DATABASE_URL", "sqlite:///./test_cloud_storage.db")
os.environ.setdefault("SECRET_KEY", "test-secret-cloud")
os.environ.setdefault("FIRST_SUPERUSER_EMAIL", "admin@test.local")
os.environ.setdefault("FIRST_SUPERUSER_PASSWORD", "ChangeMe123!")
os.environ.setdefault("STORAGE_BACKEND", "s3")
os.environ.setdefault("S3_BUCKET", "test-bucket")

PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 200


class _Body:
    def __init__(self, data: bytes):
        self._data = data
        self._pos = 0

    def read(self, n=-1):
        if n is None or n < 0:
            chunk = self._data[self._pos:]
            self._pos = len(self._data)
            return chunk
        chunk = self._data[self._pos:self._pos + n]
        self._pos += len(chunk)
        return chunk

    def close(self):
        pass


class FakeS3:
    """Minimal boto3 S3 surface used by app.services.storage."""

    def __init__(self):
        self.objects = {}  # (bucket, key) -> (bytes, content_type)

    def put_object(self, Bucket, Key, Body, ContentType=None, **kw):
        data = Body if isinstance(Body, bytes) else bytes(Body)
        self.objects[(Bucket, Key)] = (data, ContentType)
        return {}

    def get_object(self, Bucket, Key, Range=None, **kw):
        if (Bucket, Key) not in self.objects:
            raise Exception("NoSuchKey")
        data, ct = self.objects[(Bucket, Key)]
        if Range:
            spec = Range.replace("bytes=", "")
            start_s, _, end_s = spec.partition("-")
            start = int(start_s or 0)
            end = int(end_s) if end_s else len(data) - 1
            data = data[start:end + 1]
        return {"Body": _Body(data), "ContentLength": len(data), "ContentType": ct}

    def head_object(self, Bucket, Key, **kw):
        if (Bucket, Key) not in self.objects:
            raise Exception("NotFound")
        data, ct = self.objects[(Bucket, Key)]
        return {"ContentLength": len(data), "ContentType": ct}

    def delete_object(self, Bucket, Key, **kw):
        self.objects.pop((Bucket, Key), None)
        return {}


def _login(c, email, pw="Password123!"):
    r = c.post("/api/v1/auth/login", json={"email": email, "password": pw})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}, r.json()["access_token"]


def test_cloud_storage_and_unread_notifications():
    try:
        os.remove("test_cloud_storage.db")
    except FileNotFoundError:
        pass
    from app.main import app
    from app.core.config import settings
    from app.services import storage as storage_svc

    fake = FakeS3()
    prev_backend, prev_bucket = settings.STORAGE_BACKEND, settings.S3_BUCKET
    settings.STORAGE_BACKEND = "s3"
    settings.S3_BUCKET = "test-bucket"
    storage_svc._S3_CLIENT_OVERRIDE = fake
    try:
        from fastapi.testclient import TestClient

        with TestClient(app) as client:
            ah, _ = _login(client, "admin@test.local", "ChangeMe123!")
            for name, email in [("Cloud A", "cla@test.local"), ("Cloud B", "clb@test.local"), ("Cloud C", "clc@test.local")]:
                r = client.post("/api/v1/auth/register", json={"full_name": name, "email": email, "password": "Password123!"})
                assert r.status_code == 200, r.text
            users = {u["email"]: u for u in client.get("/api/v1/users", headers=ah).json()}
            for u in users.values():
                if u["email"].endswith("@test.local") and "admin@test.local" not in u["email"]:
                    client.patch(f"/api/v1/users/{u['id']}", json={"is_approved": True, "is_verified": True}, headers=ah)
            a_h, _ = _login(client, "cla@test.local")
            b_h, b_tok = _login(client, "clb@test.local")
            c_h, _ = _login(client, "clc@test.local")
            a, b, c = users["cla@test.local"], users["clb@test.local"], users["clc@test.local"]

            # ---- TEST 1: assignment image lives in cloud, survives restart
            r = client.post("/api/v1/assignments", headers=ah, json={
                "title": "Cloud Image Assignment", "description": "d", "instructions": "i",
                "max_score": 100, "status": "published", "target_type": "all",
            })
            assert r.status_code == 200, r.text
            aid = r.json()["id"]
            r = client.post(f"/api/v1/assignments/{aid}/submissions", headers=a_h, json={"status": "draft"})
            assert r.status_code == 200, r.text
            sub_id = r.json()["id"]
            r = client.post(f"/api/v1/assignments/submissions/{sub_id}/files", headers=a_h,
                            files={"file": ("work.png", io.BytesIO(PNG), "image/png")})
            assert r.status_code == 200, r.text
            f = r.json()
            assert f["storage_backend"] == "s3" and f["storage_key"], f
            assert f["is_image"] is True
            # Bytes are in the bucket, NOT on local disk.
            assert ("test-bucket", f["storage_key"]) in fake.objects
            _, local_rel = f["storage_key"], f["storage_key"]
            assert storage_svc.resolve_stored_file(f"s3/{local_rel}") is None
            r = client.get("/api/v1" + f["content_url"], headers=a_h)
            assert r.status_code == 200 and r.content == PNG
            r = client.get("/api/v1" + f["content_url"], headers=ah)  # admin can view
            assert r.status_code == 200 and r.content == PNG
            r = client.get("/api/v1" + f["content_url"], headers=b_h)  # other member denied
            assert r.status_code == 403

            # ---- TEST 2: chat image survives logout/login
            r = client.post("/api/v1/messages/conversations", headers=a_h, json={"type": "direct", "member_ids": [b["id"]]})
            cid = r.json()["id"]
            r = client.post("/api/v1/messages/attachments/upload", headers=a_h, data={"conversation_id": cid},
                            files={"file": ("chat.png", io.BytesIO(PNG), "image/png")})
            assert r.status_code == 200, r.text
            att = r.json()
            assert att["storage_backend"] == "s3"
            r = client.post(f"/api/v1/messages/conversations/{cid}/messages", headers=a_h,
                            json={"content": "see this", "message_type": "image", "attachment_ids": [att["id"]]})
            assert r.status_code == 200, r.text
            assert r.json()["attachments"][0]["storage_backend"] == "s3"
            b_h2, b_tok2 = _login(client, "clb@test.local")  # fresh login == TEST 2/6 pattern
            r = client.get(f"/api/v1/messages/attachments/{att['id']}/download?token={b_tok2}")
            assert r.status_code == 200 and r.content == PNG
            # Range request -> 206 Partial Content with Content-Range (media seeking).
            r = client.get(f"/api/v1/messages/attachments/{att['id']}/download?token={b_tok2}",
                           headers={"Range": "bytes=0-9"})
            assert r.status_code == 206, (r.status_code, r.headers)
            assert r.headers.get("content-range") == f"bytes 0-9/{len(PNG)}", r.headers
            assert r.content == PNG[:10]
            r = client.get(f"/api/v1/messages/attachments/{att['id']}/download", headers=c_h)
            assert r.status_code == 403

            # ---- TEST 3/4/5: unread counts, no mark-on-fetch, explicit read
            for i in range(4):
                r = client.post(f"/api/v1/messages/conversations/{cid}/messages", headers=a_h, json={"content": f"msg {i}"})
                assert r.status_code == 200, r.text
            summary = client.get("/api/v1/messages/unread-summary", headers=b_h2).json()
            # 1 image message + 4 texts from A = 5 unread for B (TEST 4)
            assert summary["total_unread"] == 5, summary
            mine = [x for x in summary["conversations"] if x["conversation_id"] == cid][0]
            assert mine["unread_count"] == 5 and mine["sender_id"] == a["id"]
            # Sender never counts own messages.
            assert client.get("/api/v1/messages/unread-summary", headers=a_h).json()["total_unread"] == 0
            # Fetching messages (polling) must NOT mark read.
            r = client.get(f"/api/v1/messages/conversations/{cid}/messages", headers=b_h2)
            assert r.status_code == 200
            assert client.get("/api/v1/messages/unread-summary", headers=b_h2).json()["total_unread"] == 5
            # Conversation list agrees.
            convs = client.get("/api/v1/messages/conversations", headers=b_h2).json()
            assert [x for x in convs if x["id"] == cid][0]["unread_count"] == 5
            # Notification history: message notifs carry actor + conversation linkage (deduplicated: 5 rows)
            notifs = client.get("/api/v1/notifications/", headers=b_h2).json()
            msg_notifs = [n for n in notifs if n["type"] == "message" and n["conversation_id"] == cid]
            assert len(msg_notifs) == 5, msg_notifs
            assert all(n["actor_name"] == "Cloud A" and n["source_message_id"] for n in msg_notifs)
            # Explicit read resets to zero and clears those notifications.
            r = client.post(f"/api/v1/messages/conversations/{cid}/read", headers=b_h2, json={})
            assert r.status_code == 200 and r.json()["unread_count"] == 0, r.text
            assert client.get("/api/v1/messages/unread-summary", headers=b_h2).json()["total_unread"] == 0
            remaining = [n for n in client.get("/api/v1/notifications/", headers=b_h2).json()
                         if n["type"] == "message" and n["conversation_id"] == cid and not n["is_read"]]
            assert remaining == []

            # ---- TEST 7: group unread counts are per-member
            r = client.post("/api/v1/messages/conversations", headers=a_h,
                            json={"type": "group", "title": "Cloud Group", "member_ids": [b["id"], c["id"]]})
            assert r.status_code == 200, r.text
            gid = r.json()["id"]
            r = client.post(f"/api/v1/messages/conversations/{gid}/messages", headers=c_h, json={"content": "hello group"})
            assert r.status_code == 200, r.text
            for h, who in [(a_h, "A"), (b_h2, "B")]:
                s = client.get("/api/v1/messages/unread-summary", headers=h).json()
                grow = [x for x in s["conversations"] if x["conversation_id"] == gid]
                assert grow and grow[0]["unread_count"] == 1, (who, s)
            assert client.get("/api/v1/messages/unread-summary", headers=c_h).json()["total_unread"] == 0

            # ---- TEST 3 (realtime): B's notifications WS gets push + unread sync
            with client.websocket_connect(f"/api/v1/notifications/ws?token={b_tok2}") as ws:
                first = ws.receive_json()  # initial unread_counts sync on connect
                assert first["type"] == "unread_counts", first
                r = client.post(f"/api/v1/messages/conversations/{cid}/messages", headers=a_h, json={"content": "realtime hello"})
                assert r.status_code == 200, r.text
                seen_types = []
                for _ in range(4):
                    ev = ws.receive_json()
                    seen_types.append(ev.get("type"))
                    if ev.get("type") == "notification":
                        assert ev["notification"]["actor_name"] == "Cloud A"
                        assert ev["notification"]["conversation_id"] == cid
                        assert ev["notification"]["source_message_id"]
                    if ev.get("type") == "unread_counts" and ev.get("conversation_id") == cid:
                        assert ev["total_unread"] >= 1
                    if "notification" in seen_types and "unread_counts" in seen_types:
                        break
                assert "notification" in seen_types, seen_types

            # ---- TEST 8 (reconnect): a fresh socket after disconnect gets an
            # immediate unread_counts resync with the persisted totals.
            with client.websocket_connect(f"/api/v1/notifications/ws?token={b_tok2}") as ws2:
                sync = ws2.receive_json()
                assert sync["type"] == "unread_counts", sync
                assert sync["total_unread"] >= 2, sync  # 1 realtime + 1 group, still unread

            # ---- Avatar: cloud-backed, servable, extension preserved
            r = client.post("/api/v1/users/me/avatar", headers=b_h2, files={"file": ("me.png", io.BytesIO(PNG), "image/png")})
            assert r.status_code == 200, r.text
            assert r.json()["avatar_url"].endswith(".png"), r.json()["avatar_url"]
            r = client.get(r.json()["avatar_url"].replace("/api/v1", "/api/v1", 1)) if False else client.get(f"/api/v1/users/{b['id']}/avatar.png")
            assert r.status_code == 200 and r.content == PNG

        # ---- TEST 6: simulated backend restart / redeploy (new client, fresh login)
        from fastapi.testclient import TestClient

        with TestClient(app) as client2:
            b_h3, _ = _login(client2, "clb@test.local")
            assert client2.get("/health").json()["storage_backend"] == "s3"
            # Assignment + chat images still retrievable from the bucket.
            a_h3, _ = _login(client2, "cla@test.local")
            subs = client2.get("/api/v1/assignments/submissions/my", headers=a_h3).json()
            file_out = [s for s in subs if s["assignment_id"]][0]["files"][0]
            r = client2.get("/api/v1" + file_out["content_url"], headers=a_h3)
            assert r.status_code == 200 and r.content == PNG
            # Unread state persisted across restart (1 realtime + 1 group from earlier flows).
            s = client2.get("/api/v1/messages/unread-summary", headers=b_h3).json()
            assert s["total_unread"] >= 2, s
            msgs = client2.get(f"/api/v1/messages/conversations/{cid}/messages", headers=b_h3).json()
            assert any(m["content"] == "realtime hello" for m in msgs)
    finally:
        settings.STORAGE_BACKEND = prev_backend
        settings.S3_BUCKET = prev_bucket
        storage_svc._S3_CLIENT_OVERRIDE = None
