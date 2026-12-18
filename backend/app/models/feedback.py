import enum
from datetime import datetime
from typing import Optional
from sqlalchemy import String, Text, JSON, Enum as SAEnum, DateTime, ForeignKey, func
from sqlalchemy.orm import Mapped, mapped_column, relationship
from .base import Base, SoftDeleteMixin


class FeedbackStatus(str, enum.Enum):
    submitted = "submitted"
    converted = "converted"


class Feedback(Base, SoftDeleteMixin):
    __tablename__ = "feedbacks"

    feedback_id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    target_version_id: Mapped[int] = mapped_column(ForeignKey("model_versions.version_id"), nullable=False)
    author_id: Mapped[int] = mapped_column(ForeignKey("users.user_id"), nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    coordinates: Mapped[Optional[dict]] = mapped_column(JSON, nullable=True)
    status: Mapped[FeedbackStatus] = mapped_column(
        SAEnum(FeedbackStatus), default=FeedbackStatus.submitted, nullable=False
    )
    resolved_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    # 回饋提出的時間（UTC），追溯「誰在什麼時候提出什麼意見」需要它。
    created_at: Mapped[Optional[datetime]] = mapped_column(DateTime, server_default=func.now(), nullable=True)
    author = relationship("User", lazy="joined")

    @property
    def author_name(self) -> Optional[str]:
        return self.author.name if self.author else None

    @property
    def author_role(self) -> Optional[str]:
        return self.author.role.value if self.author else None
