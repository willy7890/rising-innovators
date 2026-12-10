from fastapi import APIRouter, Depends, UploadFile, File, HTTPException, Request
from fastapi.responses import Response
from app.core.deps import get_current_active_user
from app.core.config import settings
from app.models.user import User
from app.services.storage import save_upload, serve_stored, media_type_for, is_cloud_ref, s3_key_for_ref, public_url_for_stored

router = APIRouter()

# Only profile-type objects (avatars, group pictures) are reachable through
# the public key-based content endpoint. Submission/chat media always goes
# through their authorization-checked endpoints. Keys contain unguessable
# uuid filenames, matching the exposure of the old public /uploads mount.
_PUBLIC_CONTENT_PREFIXES = ("avatars/", "groups/", "general/")


@router.post("/upload")
def upload_file(file: UploadFile = File(...), folder: str = "general", current_user: User = Depends(get_current_active_user)):
    # basic folder sanitization
    folder = "".join(c for c in folder if c.isalnum() or c in ("-", "_", "/")).strip("/") or "general"
    meta = save_upload(file, folder=folder)
    # file_path stays the canonical stored reference (s3/<key> in cloud mode,
    # /uploads/... locally) so callers persist it verbatim in the DB;
    # `url` is the browser-servable form (authorization-free content endpoint
    # for cloud objects, the legacy /uploads path locally).
    return {**meta, "url": public_url_for_stored(meta["file_path"])}


@router.get("/content/{key:path}")
def get_public_content(key: str, request: Request):
    """Stream a public profile object by storage key (avatars/group pics)."""
    clean = key.replace("\\", "/").strip("/")
    if ".." in clean.split("/") or not any(clean.startswith(p) for p in _PUBLIC_CONTENT_PREFIXES):
        # Also allow S3_PREFIX-prefixed keys.
        prefix = (settings.S3_PREFIX or "").strip().strip("/")
        if not prefix or not clean.startswith(prefix + "/"):
            raise HTTPException(status_code=404, detail="File not found")
        # Strip the configured prefix for the prefix check on the remainder.
        if not any(clean[len(prefix) + 1:].startswith(p) for p in _PUBLIC_CONTENT_PREFIXES):
            raise HTTPException(status_code=404, detail="File not found")
    file_path = f"s3/{clean}" if settings.storage_is_cloud else f"/uploads/{clean}"
    if settings.storage_is_cloud and not is_cloud_ref(file_path):
        raise HTTPException(status_code=404, detail="File not found")
    resp = serve_stored(
        file_path,
        media_type=media_type_for(clean),
        filename=clean.rsplit("/", 1)[-1],
        inline=True,
        range_header=request.headers.get("range"),
        extra_headers={"Cache-Control": "public, max-age=86400"},
    )
    if resp is None:
        raise HTTPException(status_code=404, detail="File not found")
    return resp
