from fastapi import APIRouter, Depends, UploadFile, File, HTTPException
from app.core.deps import get_current_active_user
from app.models.user import User
from app.services.storage import save_upload

router = APIRouter()


@router.post("/upload")
def upload_file(file: UploadFile = File(...), folder: str = "general", current_user: User = Depends(get_current_active_user)):
    # basic folder sanitization
    folder = "".join(c for c in folder if c.isalnum() or c in ("-", "_", "/")).strip("/") or "general"
    meta = save_upload(file, folder=folder)
    return meta
