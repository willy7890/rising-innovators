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
