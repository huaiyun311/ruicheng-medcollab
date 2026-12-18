"""add mesh_closed to model_versions and created_at to feedbacks

Revision ID: a1c3e5f7b902
Revises: 9b8c7d6e5f4a
Create Date: 2026-12-18
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "a1c3e5f7b902"
down_revision: Union[str, None] = "9b8c7d6e5f4a"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("model_versions", sa.Column("mesh_closed", sa.Boolean(), nullable=True))
    op.add_column("feedbacks", sa.Column("created_at", sa.DateTime(), server_default=sa.func.now(), nullable=True))
    # 既有回饋沒有時間：從事件紀錄（comment.created）補回提出時間。
    op.execute(
        "UPDATE feedbacks f JOIN events e ON e.target_type = 'feedback' "
        "AND e.target_id = f.feedback_id AND e.event_type = 'comment.created' "
        "SET f.created_at = e.created_at"
    )


def downgrade() -> None:
    op.drop_column("feedbacks", "created_at")
    op.drop_column("model_versions", "mesh_closed")
