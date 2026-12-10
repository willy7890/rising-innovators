"""Admin assignment management: category column + edit-history table.

Additive only: nullable column and a new table. Existing assignments,
submissions, reviews and criteria are untouched. The app's startup hook
also ensures the column idempotently when migrations are not run.

Revision ID: 0001_admin_assignment_management
Revises:
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0001_admin_assignment_management"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    tables = set(insp.get_table_names())
    if "assignments" not in tables:
        # Fresh database: the app creates the schema via create_all on
        # startup; this migration only stamps the revision. (Guard added so
        # `alembic upgrade head` also works on an empty DB.)
        return
    columns = {c["name"] for c in insp.get_columns("assignments")}
    if "category" not in columns:
        op.add_column("assignments", sa.Column("category", sa.String(100), nullable=True))
    if "assignment_edit_history" in tables:
        return
    op.create_table(
        "assignment_edit_history",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column(
            "assignment_id",
            sa.String(36),
            sa.ForeignKey("assignments.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("actor_id", sa.String(36), sa.ForeignKey("users.id"), nullable=True),
        sa.Column("action", sa.String(50), nullable=False),
        sa.Column("changed_fields", sa.Text(), nullable=True),
        sa.Column("summary", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index(
        "ix_assignment_edit_history_assignment",
        "assignment_edit_history",
        ["assignment_id"],
    )


def downgrade() -> None:
    op.drop_index("ix_assignment_edit_history_assignment", table_name="assignment_edit_history")
    op.drop_table("assignment_edit_history")
    op.drop_column("assignments", "category")
