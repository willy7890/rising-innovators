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
    safe_name = f"{uuid.uuid4().hex}{ext}"
    dest_dir = os.path.join(settings.uploads_dir, folder)
    os.makedirs(dest_dir, exist_ok=True)
    dest_path = os.path.join(dest_dir, safe_name)
    with open(dest_path, "wb") as f:
        f.write(content)
    rel_path = f"/uploads/{folder}/{safe_name}"
    return {
        "file_name": filename,
        "file_path": rel_path,
        "file_type": file.content_type or "application/octet-stream",
        "file_size": len(content),
    }


def delete_local_upload(file_path: str | None) -> None:
    """Delete a stored upload if it is inside a managed storage directory."""
    if not file_path:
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

