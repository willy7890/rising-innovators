import os

import uvicorn

if __name__ == "__main__":
    # Render injects $PORT (preserve that configuration); locally default to
    # 8000. Autoreload only for local runs, never on Render.
    port = int(os.environ.get("PORT", "8000"))
    uvicorn.run(
        "app.main:app",
        host="0.0.0.0",
        port=port,
        reload="PORT" not in os.environ,
    )
