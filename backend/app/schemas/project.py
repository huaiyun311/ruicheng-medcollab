from datetime import datetime
from typing import Optional
from pydantic import BaseModel
from app.timeutil import UTCDateTime


class ProjectCreate(BaseModel):
    name: str
    description: Optional[str] = None
    product_id: Optional[int] = None
    product_name: Optional[str] = None
    material_name: Optional[str] = None


class ProjectOut(BaseModel):
    project_id: int
    name: str
    description: Optional[str]
    status: str
    owner_id: int
    product_id: Optional[int] = None
    product_name: Optional[str] = None
    material_name: Optional[str] = None
    updated_at: Optional[UTCDateTime] = None
    current_access_level: Optional[str] = None

    model_config = {"from_attributes": True}
