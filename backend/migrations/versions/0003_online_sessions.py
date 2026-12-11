"""Online/physical session attendance modes + attendance-code expiry.

Additive only:
- sessions.attendance_mode ('online'|'physical', existing rows default to
  'physical' so historical GPS sessions/records are untouched).
- sessions.attendance_code_expires_at (when the manual code stops working;
  NULL = no code expiry recorded, legacy codes keep working).

Revision ID: 0003_online_sessions
Revises: 0002_cloud_storage_and_message_notifications
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0003_online_sessions"
down_revision: Union[str, None] = "0002_cloud_storage_and_message_notifications"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    if "sessions" not in insp.get_table_names():
        return
    existing = {c["name"] for c in insp.get_columns("sessions")}
    if "attendance_mode" not in existing:
        op.add_column("sessions", sa.Column("attendance_mode", sa.String(20), nullable=False, server_default="physical"))
    if "attendance_code_expires_at" not in existing:
        op.add_column("sessions", sa.Column("attendance_code_expires_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    if "sessions" not in insp.get_table_names():
        return
    existing = {c["name"] for c in insp.get_columns("sessions")}
    for col in ("attendance_code_expires_at", "attendance_mode"):
        if col in existing:
            op.drop_column("sessions", col)
