import os
import uuid
from fastapi import UploadFile, HTTPException
from app.core.config import settings

ALLOWED_EXTENSIONS = {
    ".png", ".jpg", ".jpeg", ".gif", ".webp",
    ".pdf", ".doc", ".docx", ".txt", ".md",
    ".zip", ".csv", ".ppt", ".pptx", ".xls", ".xlsx",
    ".mp4", ".mov", ".webm", ".mkv",
    ".mp3", ".wav", ".ogg", ".m4a", ".aac",
}
IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp"}
CHAT_IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp"}
CHAT_VIDEO_EXTENSIONS = {".mp4", ".webm", ".mov"}
CHAT_AUDIO_EXTENSIONS = {".webm", ".ogg", ".mp3", ".wav", ".m4a", ".aac", ".mp4"}
CHAT_DOC_EXTENSIONS = {".pdf", ".doc", ".docx", ".txt", ".md", ".zip", ".csv", ".ppt", ".pptx", ".xls", ".xlsx"}
MAX_FILE_SIZE = 10 * 1024 * 1024  # 10MB
MAX_AVATAR_SIZE = 5 * 1024 * 1024  # 5MB
MAX_CHAT_MEDIA_SIZE = 25 * 1024 * 1024  # 25MB for chat media/docs

# Assignment submission attachments. Images are previewed inline by reviewers.
SUBMISSION_IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp", ".gif"}
SUBMISSION_DOC_EXTENSIONS = {".pdf", ".doc", ".docx", ".txt", ".md", ".csv", ".ppt", ".pptx", ".xls", ".xlsx", ".zip"}
SUBMISSION_ALLOWED_EXTENSIONS = SUBMISSION_IMAGE_EXTENSIONS | SUBMISSION_DOC_EXTENSIONS
SUBMISSION_MAX_FILE_SIZE = 10 * 1024 * 1024  # 10MB

_MEDIA_TYPES = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".pdf": "application/pdf",
    ".txt": "text/plain; charset=utf-8",
    ".md": "text/plain; charset=utf-8",
    ".csv": "text/csv; charset=utf-8",
    ".doc": "application/msword",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".ppt": "application/vnd.ms-powerpoint",
    ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ".xls": "application/vnd.ms-excel",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".zip": "application/zip",
    ".mp4": "video/mp4",
    ".mov": "video/quicktime",
    ".webm": "video/webm",
    ".mp3": "audio/mpeg",
    ".wav": "audio/wav",
    ".ogg": "audio/ogg",
    ".m4a": "audio/mp4",
    ".aac": "audio/aac",
}


def _looks_like(ext: str, content: bytes) -> bool:
    """Content sniffing so a client cannot bypass the whitelist with a fake MIME type."""
    head = content[:16]
    if ext == ".png":
        return head.startswith(b"\x89PNG\r\n\x1a\n")
    if ext in (".jpg", ".jpeg"):
        return head.startswith(b"\xff\xd8\xff")
    if ext == ".webp":
        return head[:4] == b"RIFF" and head[8:12] == b"WEBP"
    if ext == ".gif":
        return head[:6] in (b"GIF87a", b"GIF89a")
    if ext == ".pdf":
        return content[:5] == b"%PDF-"
    if ext == ".zip":
        return head[:2] == b"PK"
    if ext in (".docx", ".pptx", ".xlsx"):
        return head[:2] == b"PK"
    return True



def _validate_upload(file: UploadFile, content: bytes, *, allowed_extensions: set[str], max_size: int) -> str:
    filename = file.filename or "upload"
    ext = os.path.splitext(filename)[1].lower()
    if ext not in allowed_extensions:
        raise HTTPException(status_code=400, detail=f"File type '{ext}' is not allowed")
    if len(content) > max_size:
        raise HTTPException(status_code=400, detail=f"File too large (max {max_size // (1024 * 1024)}MB)")
    # Basic content-type sanity check for images
    if allowed_extensions == IMAGE_EXTENSIONS:
        ct = (file.content_type or "").lower()
        if ct and not ct.startswith("image/"):
            raise HTTPException(status_code=400, detail="Invalid image file")
    return ext


# ---------------------------------------------------------------------------
# Cloud object storage (S3-compatible) — the permanent store in production.
#
# Stored references (kept in the DB `file_path` columns):
#   legacy local public : "/uploads/<folder>/<name>"   (dev only / migrated)
#   legacy local private: "private/<folder>/<name>"    (dev only / migrated)
#   cloud               : "s3/<key>"                   (permanent, any backend)
# The bucket is PRIVATE: bytes are only ever served through the
# authorization-checked API endpoints (submission content, chat attachment
# download), which stream from cloud storage. Avatars/group pictures use the
# public-by-key content endpoints for the (unguessable, uuid-named) keys.
# ---------------------------------------------------------------------------

S3_REF_PREFIX = "s3/"

# Test seam: inject a fake client (in-memory dict) with the boto3 S3 surface
# we use (put_object/get_object/delete_object/head_object). Production code
# never sets this; _get_s3_client() builds a real boto3 client.
_S3_CLIENT_OVERRIDE = None


def _s3_key(folder: str, safe_name: str) -> str:
    prefix = (settings.S3_PREFIX or "").strip().strip("/")
    clean_folder = _sanitize_folder(folder)
    parts = [p for p in [prefix, clean_folder, safe_name] if p]
    return "/".join(parts)


def _get_s3_client():
    if _S3_CLIENT_OVERRIDE is not None:
        return _S3_CLIENT_OVERRIDE
    if not settings.s3_bucket_name_resolved:
        raise HTTPException(
            status_code=503,
            detail="Cloud storage is not configured (set S3_BUCKET or S3_BUCKET_NAME).",
        )
    try:
        import boto3
    except ImportError as exc:  # pragma: no cover - ops misconfiguration
        raise HTTPException(
            status_code=503,
            detail="Cloud storage driver (boto3) is not installed on the server.",
        ) from exc
    kwargs: dict = {"region_name": settings.S3_REGION or None}
    if settings.S3_ENDPOINT_URL:
        kwargs["endpoint_url"] = settings.S3_ENDPOINT_URL
    if settings.S3_ACCESS_KEY_ID:
        kwargs["aws_access_key_id"] = settings.S3_ACCESS_KEY_ID
    if settings.S3_SECRET_ACCESS_KEY:
        kwargs["aws_secret_access_key"] = settings.S3_SECRET_ACCESS_KEY
    return boto3.client("s3", **kwargs)


def _s3_put(key: str, content: bytes, content_type: str) -> None:
    client = _get_s3_client()
    client.put_object(
        Bucket=settings.s3_bucket_name_resolved,
        Key=key,
        Body=content,
        ContentType=content_type or "application/octet-stream",
    )


def _s3_ref(key: str) -> str:
    return f"{S3_REF_PREFIX}{key}"


def s3_key_for_ref(file_path: str | None) -> str | None:
    if file_path and file_path.startswith(S3_REF_PREFIX):
        return file_path[len(S3_REF_PREFIX):] or None
    return None


def is_cloud_ref(file_path: str | None) -> bool:
    return bool(file_path and file_path.startswith(S3_REF_PREFIX))


def put_stored_bytes(file_path: str, content: bytes, content_type: str) -> None:
    """Write bytes to whichever backend a stored reference points at."""
    key = s3_key_for_ref(file_path)
    if key:
        _s3_put(key, content, content_type)
        return
    # Local write path (used by the migration script for completeness).
    local_path = _local_path_for_ref(file_path, must_exist=False)
    if not local_path:
        raise HTTPException(status_code=400, detail="Invalid storage reference")
    os.makedirs(os.path.dirname(local_path), exist_ok=True)
    with open(local_path, "wb") as f:
        f.write(content)


def read_stored_bytes(file_path: str | None) -> bytes | None:
    """Return the full bytes for a stored reference, or None if missing."""
    if not file_path:
        return None
    key = s3_key_for_ref(file_path)
    if key:
        try:
            resp = _get_s3_client().get_object(Bucket=settings.s3_bucket_name_resolved, Key=key)
            return resp["Body"].read()
        except Exception:
            return None
    local = resolve_stored_file(file_path)
    if not local:
        return None
    with open(local, "rb") as f:
        return f.read()


def stream_stored(file_path: str | None, range_header: str | None = None):
    """Return (chunk_iterator, length_or_None, content_range_or_None).

    For cloud refs this streams the boto3 response body with optional HTTP
    Range passthrough (video/audio seeking); for local refs it streams the file.
    The content_range (e.g. "bytes 0-99/208") is only set for cloud Range
    requests so serve_stored can answer 206 Partial Content.
    """
    if not file_path:
        return None, None, None
    key = s3_key_for_ref(file_path)
    if key:
        try:
            kwargs: dict = {"Bucket": settings.s3_bucket_name_resolved, "Key": key}
            if range_header:
                kwargs["Range"] = range_header
            resp = _get_s3_client().get_object(**kwargs)
        except Exception:
            return None, None, None
        body = resp.get("Body")

        def _chunks():
            try:
                while True:
                    chunk = body.read(1024 * 256)
                    if not chunk:
                        break
                    yield chunk
            finally:
                try:
                    body.close()
                except Exception:
                    pass

        length = resp.get("ContentLength")
        content_range = resp.get("ContentRange") if range_header else None
        if range_header and not content_range and length is not None:
            # Synthesize Content-Range for clients/fakes that omit it: sliced
            # length + parsed start (simple "bytes=start-end" / suffix forms).
            try:
                spec = range_header[len("bytes="):] if range_header.startswith("bytes=") else range_header
                start_s, _, end_s = spec.partition("-")
                if start_s:
                    start = int(start_s)
                    end = int(end_s) if end_s else start + length - 1
                else:  # suffix range: last N bytes; total unknown without HEAD
                    end = None
                    start = None
                if start is not None and end is not None:
                    total = end + 1 if not end_s else None
                    if total is None:
                        head = _get_s3_client().head_object(Bucket=settings.s3_bucket_name_resolved, Key=key)
                        total = head.get("ContentLength")
                    if total is not None:
                        content_range = f"bytes {start}-{end}/{total}"
            except Exception:
                content_range = None
        return _chunks(), length, content_range
    local = resolve_stored_file(file_path)
    if not local:
        return None, None, None

    def _file_chunks():
        with open(local, "rb") as f:
            while True:
                chunk = f.read(1024 * 256)
                if not chunk:
                    break
                yield chunk

    return _file_chunks(), os.path.getsize(local), None


def stored_exists(file_path: str | None) -> bool:
    if not file_path:
        return False
    key = s3_key_for_ref(file_path)
    if key:
        try:
            _get_s3_client().head_object(Bucket=settings.s3_bucket_name_resolved, Key=key)
            return True
        except Exception:
            return False
    return resolve_stored_file(file_path) is not None


def delete_stored(file_path: str | None) -> None:
    """Delete from whichever backend the reference points at (best effort)."""
    if not file_path:
        return
    key = s3_key_for_ref(file_path)
    if key:
        try:
            _get_s3_client().delete_object(Bucket=settings.s3_bucket_name_resolved, Key=key)
        except Exception:
            pass
        return
    delete_local_upload(file_path)


def public_url_for_stored(file_path: str | None) -> str | None:
    """Browser-servable URL for a stored reference (avatars/group pictures).

    Cloud refs are served through the key-based content endpoint; the key
    contains an unguessable uuid filename (same exposure as the old public
    /uploads static mount). Legacy/https refs pass through unchanged so
    existing rows and tests keep working.
    """
    if not file_path:
        return None
    if file_path.startswith(("http://", "https://", "/api/v1/", "/uploads/")):
        return file_path
    key = s3_key_for_ref(file_path)
    if key:
        from urllib.parse import quote

        return f"/api/v1/files/content/{quote(key)}"
    return file_path


def avatar_url_for(user) -> str | None:
    """Servable avatar URL for a user row (cloud refs route via the avatar
    endpoint so they never expire; legacy local/https refs pass through)."""
    raw = getattr(user, "avatar_url", None)
    if not raw:
        return None
    if is_cloud_ref(raw):
        ext = os.path.splitext(s3_key_for_ref(raw) or "")[1].lower()
        return f"/api/v1/users/{user.id}/avatar{ext if ext in IMAGE_EXTENSIONS else ''}"
    return raw


def save_upload(file: UploadFile, folder: str = "general", *, allowed_extensions: set[str] | None = None, max_size: int | None = None) -> dict:
    filename = file.filename or "upload"
    allowed = allowed_extensions or ALLOWED_EXTENSIONS
    limit = max_size or MAX_FILE_SIZE
    declared_size = getattr(file, "size", None)
    if declared_size is not None and declared_size > limit:
        raise HTTPException(status_code=400, detail=f"File too large (max {limit // (1024 * 1024)}MB)")
    content = file.file.read(limit + 1)
    if len(content) > limit:
        raise HTTPException(status_code=400, detail=f"File too large (max {limit // (1024 * 1024)}MB)")
    ext = _validate_upload(file, content, allowed_extensions=allowed, max_size=limit)
    if not _looks_like(ext, content):
        raise HTTPException(status_code=400, detail="File contents do not match the declared file type")
    safe_name = f"{uuid.uuid4().hex}{ext}"
    media_type = _MEDIA_TYPES.get(ext) or file.content_type or "application/octet-stream"
    if settings.storage_is_cloud:
        key = _s3_key(folder, safe_name)
        _s3_put(key, content, media_type)
        return {
            "file_name": filename,
            "file_path": _s3_ref(key),
            "file_type": media_type,
            "file_size": len(content),
            "storage_backend": "s3",
            "storage_key": key,
        }
    safe_folder = _sanitize_folder(folder)
    dest_dir = os.path.join(settings.uploads_dir, safe_folder)
    os.makedirs(dest_dir, exist_ok=True)
    dest_path = os.path.join(dest_dir, safe_name)
    with open(dest_path, "wb") as f:
        f.write(content)
    rel_path = f"/uploads/{safe_folder}/{safe_name}"
    return {
        "file_name": filename,
        "file_path": rel_path,
        "file_type": media_type,
        "file_size": len(content),
        "storage_backend": "local",
        "storage_key": rel_path,
    }


def _local_path_for_ref(file_path: str | None, *, must_exist: bool = True) -> str | None:
    if not file_path:
        return None
    if file_path.startswith("/uploads/"):
        root, rel = settings.uploads_dir, file_path[len("/uploads/"):]
    elif file_path.startswith("private/"):
        root, rel = settings.private_uploads_dir, file_path[len("private/"):]
    elif file_path.startswith("/private/"):
        root, rel = settings.private_uploads_dir, file_path[len("/private/"):]
    else:
        return None
    root_abs = os.path.abspath(root)
    dest = os.path.abspath(os.path.join(root_abs, rel))
    if not dest.startswith(root_abs + os.sep):
        return None
    if must_exist and not os.path.isfile(dest):
        return None
    return dest


def delete_local_upload(file_path: str | None) -> None:
    """Delete a stored upload if it is inside a managed storage directory.

    Cloud references are deleted from the bucket as well, so callers that
    historically called this for local paths clean up correctly either way.
    """
    if not file_path:
        return
    if is_cloud_ref(file_path):
        try:
            _get_s3_client().delete_object(Bucket=settings.s3_bucket_name_resolved, Key=s3_key_for_ref(file_path))
        except Exception:
            pass
        return
    dest_path = resolve_stored_file(file_path)
    if not dest_path:
        return
    try:
        if os.path.exists(dest_path):
            os.remove(dest_path)
    except Exception:
        # Do not fail the request if cleanup fails; reference is already removed/updated.
        pass


def _sanitize_folder(folder: str) -> str:
    parts = [p for p in folder.replace("\\", "/").split("/") if p and p not in (".", "..")]
    clean = "/".join("".join(c for c in p if c.isalnum() or c in ("-", "_")) for p in parts)
    return clean.strip("/") or "general"


def save_private_upload(
    file: UploadFile,
    folder: str = "submissions",
    *,
    allowed_extensions: set[str] | None = None,
    max_size: int | None = None,
) -> dict:
    """Store an upload outside the public static mount.

    The returned ``file_path`` uses a ``private/`` prefix and is only readable via
    the authorization-checked submission file endpoint.
    """
    filename = file.filename or "upload"
    allowed = allowed_extensions or SUBMISSION_ALLOWED_EXTENSIONS
    limit = max_size or SUBMISSION_MAX_FILE_SIZE
    # Reject oversized uploads before reading the whole body into memory.
    declared_size = getattr(file, "size", None)
    if declared_size is not None and declared_size > limit:
        raise HTTPException(status_code=400, detail=f"File too large (max {limit // (1024 * 1024)}MB)")
    content = file.file.read(limit + 1)
    if len(content) > limit:
        raise HTTPException(status_code=400, detail=f"File too large (max {limit // (1024 * 1024)}MB)")
    ext = _validate_upload(file, content, allowed_extensions=allowed, max_size=limit)
    if not _looks_like(ext, content):
        raise HTTPException(status_code=400, detail="File contents do not match the declared file type")
    safe_name = f"{uuid.uuid4().hex}{ext}"
    safe_folder = _sanitize_folder(folder)
    if settings.storage_is_cloud:
        # Private bucket + "private/" key prefix; only served through the
        # authorization-checked submission-content endpoint.
        key = _s3_key(f"private/{safe_folder}", safe_name)
        media_type = _MEDIA_TYPES.get(ext, "application/octet-stream")
        _s3_put(key, content, media_type)
        return {
            "file_name": filename[:255],
            "file_path": _s3_ref(key),
            "file_type": media_type,
            "file_size": len(content),
            "storage_backend": "s3",
            "storage_key": key,
        }
    dest_dir = os.path.join(settings.private_uploads_dir, safe_folder)
    os.makedirs(dest_dir, exist_ok=True)
    dest_path = os.path.join(dest_dir, safe_name)
    root = os.path.abspath(settings.private_uploads_dir)
    if not os.path.abspath(dest_path).startswith(root + os.sep):
        raise HTTPException(status_code=400, detail="Invalid upload path")
    with open(dest_path, "wb") as f:
        f.write(content)
    return {
        "file_name": filename[:255],
        "file_path": f"private/{safe_folder}/{safe_name}",
        "file_type": _MEDIA_TYPES.get(ext, "application/octet-stream"),
        "file_size": len(content),
        "storage_backend": "local",
        "storage_key": f"private/{safe_folder}/{safe_name}",
    }


def resolve_stored_file(file_path: str | None) -> str | None:
    """Map a stored DB path to an absolute local path, staying inside a managed root.

    Supports new private files (``private/...``) and legacy public uploads
    (``/uploads/...``) created before private storage was introduced.
    """
    if not file_path:
        return None
    if file_path.startswith("/uploads/"):
        root = settings.uploads_dir
        rel = file_path[len("/uploads/"):]
    elif file_path.startswith("private/"):
        root = settings.private_uploads_dir
        rel = file_path[len("private/"):]
    elif file_path.startswith("/private/"):
        root = settings.private_uploads_dir
        rel = file_path[len("/private/"):]
    else:
        return None
    root_abs = os.path.abspath(root)
    dest = os.path.abspath(os.path.join(root_abs, rel))
    if not dest.startswith(root_abs + os.sep):
        return None
    if not os.path.isfile(dest):
        return None
    return dest


def media_type_for(file_path: str | None, fallback: str | None = None) -> str:
    ext = os.path.splitext(file_path or "")[1].lower()
    return _MEDIA_TYPES.get(ext) or fallback or "application/octet-stream"


def is_previewable_image(file_path: str | None) -> bool:
    ext = os.path.splitext(file_path or "")[1].lower()
    return ext in SUBMISSION_IMAGE_EXTENSIONS


def serve_stored(file_path: str | None, *, media_type: str | None = None,
                 filename: str | None = None, inline: bool = True,
                 range_header: str | None = None, extra_headers: dict | None = None):
    """Build a Response streaming a stored object from local disk or cloud.

    Local refs use FileResponse (native Range support); cloud refs stream the
    S3 body, forwarding the Range header when the client sent one. Returns
    None when the object does not exist in either backend.
    """
    from fastapi.responses import FileResponse, StreamingResponse

    resolved_type = media_type or media_type_for(file_path)
    headers: dict = {"X-Content-Type-Options": "nosniff", "Accept-Ranges": "bytes"}
    if filename:
        safe_ascii = "".join(c if 32 <= ord(c) < 127 and c not in '"\\' else "_" for c in filename)
        disposition = "inline" if inline else "attachment"
        headers["Content-Disposition"] = f'{disposition}; filename="{safe_ascii}"'
    if extra_headers:
        headers.update(extra_headers)

    key = s3_key_for_ref(file_path)
    if key:
        chunks, length, content_range = stream_stored(file_path, range_header=range_header)
        if chunks is None:
            return None
        if length is not None:
            headers["Content-Length"] = str(length)
        status_code = 200
        if content_range:
            headers["Content-Range"] = content_range
            status_code = 206
        return StreamingResponse(chunks, media_type=resolved_type, headers=headers, status_code=status_code)
    local = resolve_stored_file(file_path)
    if not local:
        return None
    return FileResponse(local, media_type=resolved_type, headers=headers)

