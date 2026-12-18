from typing import Optional
from pydantic import BaseModel
from app.timeutil import UTCDateTime


class Coordinates(BaseModel):
    x: float
    y: float
    z: float


class FeedbackCreate(BaseModel):
    content: str
    coordinates: Optional[Coordinates] = None


class FeedbackUpdate(BaseModel):
    content: str


class FeedbackOut(BaseModel):
    feedback_id: int
    target_version_id: int
    author_id: int
    content: str
    coordinates: Optional[dict]
    status: str
    author_name: Optional[str] = None
    author_role: Optional[str] = None
    created_at: Optional[UTCDateTime] = None

    model_config = {"from_attributes": True}
