"""Regression: AssignmentOut must serialize when Assignment.files contains ORM objects.

Covers the production bug where model_validate(a) tried to validate a.files
(AssignmentFile ORM instances) against AssignmentFileOut before we computed
url/is_image, causing Pydantic ValidationError.
"""
import os
from datetime import datetime, timezone

os.environ.setdefault("DATABASE_URL", "sqlite:///./test_suite.db")
os.environ.setdefault("SECRET_KEY", "test-secret")
os.environ.setdefault("FIRST_SUPERUSER_EMAIL", "admin@test.local")
os.environ.setdefault("FIRST_SUPERUSER_PASSWORD", "ChangeMe123!")


def test_assignment_out_serializes_orm_files():
    from app.api.v1.endpoints.assignments import _assignment_out
    from app.models.learning import Assignment, AssignmentFile

    a = Assignment(
        id="a1",
        title="Test Assignment",
        description="desc",
        instructions=None,
        category=None,
        attachment_url=None,
        due_date=None,
        max_score=100,
        priority="medium",
        status="published",
        target_type="all",
        target_id=None,
        created_by="u1",
        created_at=datetime.now(timezone.utc),
        updated_at=None,
    )
    # Simulate loaded ORM files (as they come from DB relationship)
    f1 = AssignmentFile(
        id="f1",
        assignment_id="a1",
        file_name="img1.png",
        file_path="/uploads/assignments/a1/img1.png",
        storage_backend="local",
        storage_key=None,
        file_type="image/png",
        file_size=1234,
        uploaded_by="u1",
        created_at=datetime.now(timezone.utc),
        updated_at=datetime.now(timezone.utc),
    )
    f2 = AssignmentFile(
        id="f2",
        assignment_id="a1",
        file_name="img2.jpg",
        file_path="s3/assignments/a1/img2.jpg",
        storage_backend="s3",
        storage_key="assignments/a1/img2.jpg",
        file_type="image/jpeg",
        file_size=5678,
        uploaded_by="u1",
        created_at=datetime.now(timezone.utc),
        updated_at=datetime.now(timezone.utc),
    )
    a.files = [f1, f2]

    out = _assignment_out(a)
    assert out.id == "a1"
    assert len(out.files) == 2
    assert out.files[0].file_name == "img1.png"
    assert out.files[0].is_image is True
    assert out.files[0].url  # should be computed
    assert out.files[1].file_name == "img2.jpg"


def test_assignment_out_empty_files():
    from app.api.v1.endpoints.assignments import _assignment_out
    from app.models.learning import Assignment

    a = Assignment(
        id="a2",
        title="No Files",
        max_score=50,
        priority="low",
        status="draft",
        target_type="all",
        created_by="u1",
        created_at=datetime.now(timezone.utc),
    )
    a.files = []
    out = _assignment_out(a)
    assert out.files == []
