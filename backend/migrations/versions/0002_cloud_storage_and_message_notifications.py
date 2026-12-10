"""Permanent cloud storage metadata + message notification linkage.

Additive only:
- submission_files / attachments gain storage_backend + storage_key so every
  uploaded image/file records where its bytes permanently live (local legacy
  rows default to 'local' and keep their existing file_path).
- notifications gain conversation_id + source_message_id for deep-linking
  message popups to the right conversation and deduplicating per message.
- messages gain a (conversation_id, created_at) index for unread queries.

Revision ID: 0002_cloud_storage_and_message_notifications
Revises: 0001_admin_assignment_management
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0002_cloud_storage_and_message_notifications"
down_revision: Union[str, None] = "0001_admin_assignment_management"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)

    def cols(table):
        try:
            return {c["name"] for c in insp.get_columns(table)}
        except Exception:
            return set()

    if "submission_files" in insp.get_table_names():
        existing = cols("submission_files")
        if "storage_backend" not in existing:
            op.add_column("submission_files", sa.Column("storage_backend", sa.String(20), nullable=False, server_default="local"))
        if "storage_key" not in existing:
            op.add_column("submission_files", sa.Column("storage_key", sa.String(500), nullable=True))

    if "attachments" in insp.get_table_names():
        existing = cols("attachments")
        if "storage_backend" not in existing:
            op.add_column("attachments", sa.Column("storage_backend", sa.String(20), nullable=False, server_default="local"))
        if "storage_key" not in existing:
            op.add_column("attachments", sa.Column("storage_key", sa.String(500), nullable=True))

    if "notifications" in insp.get_table_names():
        existing = cols("notifications")
        if "conversation_id" not in existing:
            op.add_column("notifications", sa.Column("conversation_id", sa.String(36), nullable=True))
            op.create_index("ix_notifications_conversation_id", "notifications", ["conversation_id"])
        if "source_message_id" not in existing:
            op.add_column("notifications", sa.Column("source_message_id", sa.String(36), nullable=True))
            op.create_index("ix_notifications_source_message_id", "notifications", ["source_message_id"])

    if "messages" in insp.get_table_names():
        indexes = {ix["name"] for ix in insp.get_indexes("messages")}
        if "ix_messages_conversation_created" not in indexes:
            op.create_index("ix_messages_conversation_created", "messages", ["conversation_id", "created_at"])


def downgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    def cols(table):
        try:
            return {c["name"] for c in insp.get_columns(table)}
        except Exception:
            return set()

    if "messages" in insp.get_table_names():
        indexes = {ix["name"] for ix in insp.get_indexes("messages")}
        if "ix_messages_conversation_created" in indexes:
            op.drop_index("ix_messages_conversation_created", table_name="messages")
    if "notifications" in insp.get_table_names():
        existing = cols("notifications")
        indexes = {ix["name"] for ix in insp.get_indexes("notifications")}
        for ix_name, col in (("ix_notifications_source_message_id", "source_message_id"),
                             ("ix_notifications_conversation_id", "conversation_id")):
            if col in existing and ix_name in indexes:
                op.drop_index(ix_name, table_name="notifications")
        if "source_message_id" in existing:
            op.drop_column("notifications", "source_message_id")
        if "conversation_id" in existing:
            op.drop_column("notifications", "conversation_id")
    if "attachments" in insp.get_table_names():
        existing = cols("attachments")
        for col in ("storage_key", "storage_backend"):
            if col in existing:
                op.drop_column("attachments", col)
    if "submission_files" in insp.get_table_names():
        existing = cols("submission_files")
        for col in ("storage_key", "storage_backend"):
            if col in existing:
                op.drop_column("submission_files", col)
