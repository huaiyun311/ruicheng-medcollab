from datetime import datetime

from pydantic import BaseModel
from app.timeutil import UTCDateTime


class ReportOut(BaseModel):
    report_id: int
    project_id: int
    uploader_id: int
    name: str
    report_type: str
    file_url: str
    created_at: UTCDateTime

    model_config = {"from_attributes": True}
