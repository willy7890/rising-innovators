#!/usr/bin/env python3
"""Migrate existing local uploads to permanent cloud object storage.

Run once after configuring STORAGE_BACKEND=s3 + S3_* on the server:

    cd backend && python ../scripts/migrate_uploads_to_s3.py --dry-run   # preview
    cd backend && python ../scripts/migrate_uploads_to_s3.py             # migrate

For every SubmissionFile / MessageAttachment whose file_path is a legacy
local path (``private/...`` or ``/uploads/...``) and every user avatar /
group avatar stored locally, this copies the bytes to the configured bucket
and rewrites the DB reference to ``s3/<key>`` (plus storage_backend /
storage_key columns). Rows already in cloud storage are skipped, local
files are kept (never deleted) until you remove them manually, and missing
local files are reported — never silently dropped.
"""
import argparse
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend"))

from app.core.config import settings  # noqa: E402
from app.core.database import SessionLocal  # noqa: E402
from app.models.learning import SubmissionFile  # noqa: E402
from app.models.messaging import Conversation, MessageAttachment  # noqa: E402
from app.models.user import User  # noqa: E402
from app.services.storage import (  # noqa: E402
    _s3_key,
    is_cloud_ref,
    media_type_for,
    put_stored_bytes,
    read_stored_bytes,
)


def migrate_ref(db, ref, *, folder_hint):
    """Copy one local ref to cloud; return (new_ref, key) or (None, reason)."""
    if not ref or is_cloud_ref(ref) or ref.startswith(("http://", "https://", "/api/v1/")):
        return None, "skip"
    content = read_stored_bytes(ref)
    if content is None:
        return None, f"MISSING local file for {ref}"
    base = os.path.basename(ref)
    key = _s3_key(folder_hint, base)
    new_ref = f"s3/{key}"
    put_stored_bytes(new_ref, content, media_type_for(ref))
    return (new_ref, key), "migrated"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dry-run", action="store_true", help="report only, do not upload or update DB")
    args = parser.parse_args()

    if not settings.storage_is_cloud:
        print("STORAGE_BACKEND is not 's3' — set it (and S3_*) before migrating.")
        return 1
    if not args.dry_run and not settings.s3_bucket_name_resolved:
        print("S3_BUCKET/S3_BUCKET_NAME is not configured.")
        return 1

    db = SessionLocal()
    migrated = skipped = missing = 0
    try:
        def handle(ref, folder_hint, apply):
            nonlocal migrated, skipped, missing
            if not ref or is_cloud_ref(ref) or ref.startswith(("http://", "https://", "/api/v1/")):
                skipped += 1
                return None
            if read_stored_bytes(ref) is None:
                missing += 1
                print(f"  MISSING: {ref} (row kept unchanged)")
                return None
            migrated += 1
            print(f"  {'would migrate' if args.dry_run else 'migrating'}: {ref}")
            if args.dry_run:
                return None
            result, _ = migrate_ref(db, ref, folder_hint=folder_hint)
            return result

        print("Submission files:")
        for sf in db.query(SubmissionFile).all():
            result = handle(sf.file_path, f"private/submissions/{sf.submission_id}", None)
            if result and not args.dry_run:
                sf.file_path, sf.storage_key = result
                sf.storage_backend = "s3"

        print("Chat attachments:")
        for att in db.query(MessageAttachment).all():
            folder = "chat"
            if att.storage_key and "/" in att.storage_key:
                folder = att.storage_key.rsplit("/", 1)[0].lstrip("/uploads/") or "chat"
            result = handle(att.file_path, folder, None)
            if result and not args.dry_run:
                att.file_path, att.storage_key = result
                att.storage_backend = "s3"

        print("Avatars:")
        for user in db.query(User).all():
            if not user.avatar_url:
                continue
            result = handle(user.avatar_url, f"avatars/{user.id}", None)
            if result and not args.dry_run:
                user.avatar_url = result[0]

        print("Group avatars:")
        for conv in db.query(Conversation).all():
            if not conv.group_avatar_url:
                continue
            result = handle(conv.group_avatar_url, "groups", None)
            if result and not args.dry_run:
                conv.group_avatar_url = result[0]

        if not args.dry_run:
            db.commit()
        print(f"\nDone. migrated={migrated} skipped={skipped} missing={missing} dry_run={args.dry_run}")
        return 2 if missing else 0
    finally:
        db.close()


if __name__ == "__main__":
    raise SystemExit(main())
