import base64
import hashlib
import hmac
import time
from minio import Minio
from app.config import settings
from datetime import timedelta
from typing import Optional, Tuple
from urllib.parse import urlencode, urlparse

BUCKET = "ruichengbio"

minio_client = Minio(
    settings.MINIO_ENDPOINT,
    access_key=settings.MINIO_ACCESS_KEY,
    secret_key=settings.MINIO_SECRET_KEY,
    secure=settings.MINIO_SECURE,
)


def ensure_bucket():
    if not minio_client.bucket_exists(BUCKET):
        minio_client.make_bucket(BUCKET)


def public_object_url(object_name: str) -> str:
    return f"{settings.PUBLIC_FILE_BASE_URL.rstrip('/')}/{BUCKET}/{object_name}"


def object_name_from_public_url(file_url: str) -> Optional[str]:
    parsed = urlparse(file_url)
    path = parsed.path.lstrip("/")
    if path.startswith(f"{BUCKET}/"):
        return path[len(BUCKET) + 1:]
    if not parsed.scheme and path and not path.startswith("demo/"):
        return path
    return None


def _proxy_signature(object_name: str, expires_at: int) -> str:
    message = f"{object_name}|{expires_at}".encode()
    return hmac.new(settings.JWT_SECRET_KEY.encode(), message, hashlib.sha256).hexdigest()


def proxy_object_url(object_name: str, minutes: int = 15) -> str:
    """同網址的檔案連結：帶有效期限與簽章，不需要登入權杖，瀏覽器的 3D 載入器可以直接讀取。"""
    expires_at = int(time.time()) + minutes * 60
    encoded = base64.urlsafe_b64encode(object_name.encode()).decode().rstrip("=")
    query = urlencode({"o": encoded, "e": expires_at, "s": _proxy_signature(object_name, expires_at)})
    return f"/api/v1/files?{query}"


def verify_proxy_request(encoded: str, expires_at: int, signature: str) -> Optional[str]:
    """簽章正確且未過期時回傳物件名稱，否則回傳 None。"""
    try:
        object_name = base64.urlsafe_b64decode(encoded + "=" * (-len(encoded) % 4)).decode()
    except Exception:
        return None
    if expires_at < int(time.time()):
        return None
    if not hmac.compare_digest(_proxy_signature(object_name, expires_at), signature):
        return None
    return object_name


def signed_object_url(file_url: str, minutes: int = 15) -> Tuple[str, Optional[int], str]:
    if file_url.startswith("/demo/"):
        return file_url, None, "demo"
    object_name = object_name_from_public_url(file_url)
    if not object_name:
        return file_url, None, "external"
    if settings.FILE_DELIVERY == "proxy":
        return proxy_object_url(object_name, minutes), minutes * 60, "proxy"
    expires = timedelta(minutes=minutes)
    # The browser uses the public endpoint rather than Docker's internal DNS.
    # A fixed region prevents the signing client from querying a host-loopback URL.
    public = urlparse(settings.PUBLIC_FILE_BASE_URL)
    signer = Minio(public.netloc, access_key=settings.MINIO_ACCESS_KEY,
                   secret_key=settings.MINIO_SECRET_KEY,
                   secure=public.scheme == "https", region="us-east-1")
    return signer.presigned_get_object(BUCKET, object_name, expires=expires), int(expires.total_seconds()), "signed"
