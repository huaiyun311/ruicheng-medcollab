"""時間輸出工具。

資料庫以 UTC 儲存時間（DATETIME 不帶時區）。API 輸出時一律標上 UTC（結尾為 Z），
前端再統一轉成台灣時間顯示，避免瀏覽器把沒有時區的字串誤當本地時間。
"""
from datetime import datetime, timezone
from typing import Annotated, Optional

from pydantic import PlainSerializer


def to_utc_iso(value: Optional[datetime]) -> Optional[str]:
    if value is None:
        return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


UTCDateTime = Annotated[datetime, PlainSerializer(to_utc_iso, return_type=str, when_used="json")]
