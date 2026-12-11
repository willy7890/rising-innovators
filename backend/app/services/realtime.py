from typing import Dict, Set
from fastapi import WebSocket

class ConnectionManager:
    def __init__(self):
        self.active: Dict[str, Set[WebSocket]] = {}  # user_id -> websockets

    async def connect(self, user_id: str, websocket: WebSocket):
        await websocket.accept()
        self.active.setdefault(user_id, set()).add(websocket)

    def disconnect(self, user_id: str, websocket: WebSocket):
        conns = self.active.get(user_id)
        if conns:
            conns.discard(websocket)
            if not conns:
                self.active.pop(user_id, None)

    async def send_to_user(self, user_id: str, payload: dict):
        for ws in list(self.active.get(user_id, set())):
            try:
                await ws.send_json(payload)
            except Exception:
                try:
                    self.disconnect(user_id, ws)
                except Exception:
                    pass

    async def broadcast(self, user_ids: list[str], payload: dict):
        for uid in set(user_ids):
            await self.send_to_user(uid, payload)

notification_manager = ConnectionManager()
chat_manager = ConnectionManager()


def ws_auth_user_id(token: str | None) -> str | None:
    """Validate a websocket access token and return the active user id, or None.

    Pure validation (no websocket accept/close side effects) so callers can
    control the handshake. Never logs the token.
    """
    from app.core.security import decode_token
    from app.core.database import SessionLocal
    from app.models.user import User

    if not token:
        return None
    payload = decode_token(token)
    if not payload or payload.get("type") != "access":
        return None
    user_id = payload.get("sub")
    if not user_id:
        return None
    db = SessionLocal()
    try:
        user = db.query(User).filter(User.id == user_id).first()
        if not user or not user.is_active or getattr(user, "is_deleted", False):
            return None
        return user_id
    finally:
        db.close()
