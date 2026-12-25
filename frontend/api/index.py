# Vercel serverless entry point: runs the FastAPI backend under /api in the same project as the frontend.
# The install step copies backend/app to frontend/api/_backend/app; locally it falls back to ../../backend.
import os
import sys

_here = os.path.dirname(os.path.abspath(__file__))
for _candidate in (os.path.join(_here, "_backend"), os.path.join(_here, "..", "..", "backend")):
    if os.path.isdir(os.path.join(_candidate, "app")):
        sys.path.insert(0, _candidate)
        break

from app.main import app as fastapi_app  # noqa: E402

app = fastapi_app
