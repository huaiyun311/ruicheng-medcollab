from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import StreamingResponse
from minio.error import S3Error

from app.storage import BUCKET, minio_client, verify_proxy_request

router = APIRouter(prefix="/api/v1/files", tags=["files"])


@router.get("")
def download_file(o: str = Query(...), e: int = Query(...), s: str = Query(...)):
    """以 file-url 發出的有效期限簽章下載模型檔，由網站轉送 MinIO 內容。"""
    object_name = verify_proxy_request(o, e, s)
    if object_name is None:
        raise HTTPException(status_code=403, detail="File link is invalid or expired")
    try:
        obj = minio_client.get_object(BUCKET, object_name)
    except S3Error:
        raise HTTPException(status_code=404, detail="File not found")

    def chunks():
        try:
            yield from obj.stream(256 * 1024)
        finally:
            obj.close()
            obj.release_conn()

    return StreamingResponse(chunks(), media_type="model/stl",
                             headers={"Cache-Control": "private, max-age=900"})
