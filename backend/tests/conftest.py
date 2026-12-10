"""Shared test configuration.

Every test module historically set its own DATABASE_URL / super-admin via
``os.environ.setdefault`` at import time. In a single pytest process the
first module imported wins, so the other modules' admin logins failed —
the suite only passed when each file was run separately.

This conftest is loaded before any test module, so it can pin ONE shared
test database + super-admin for the whole session (setdefault in the test
modules then becomes a no-op). Tests use unique member emails, so sharing
one SQLite file is safe. Cloud-storage tests still switch
``settings.STORAGE_BACKEND`` to "s3" with a fake client at runtime and
restore the local backend afterwards.
"""
import os

os.environ["DATABASE_URL"] = "sqlite:///./test_suite.db"
os.environ["SECRET_KEY"] = "test-secret"
os.environ["FIRST_SUPERUSER_EMAIL"] = "admin@test.local"
os.environ["FIRST_SUPERUSER_PASSWORD"] = "ChangeMe123!"
os.environ["STORAGE_BACKEND"] = "local"
os.environ.pop("S3_BUCKET", None)

import pytest  # noqa: E402


@pytest.fixture(scope="session", autouse=True)
def _fresh_test_db():
    """Start each session from an empty DB (the app creates tables on
    startup via TestClient). Runs before the first test imports the app."""
    try:
        os.remove("test_suite.db")
    except FileNotFoundError:
        pass
    yield
