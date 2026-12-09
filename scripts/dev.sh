#!/usr/bin/env bash
# Start anything that is not already running: backend (:8000) + frontend (:3000).
#
# Why: the frontend (Next.js, :3000) calls the FastAPI backend directly at
# http://localhost:8000/api/v1. If only the frontend is started, every API
# call (register, login, ...) fails in the browser with
# "net::ERR_CONNECTION_REFUSED" because nothing is listening on :8000.
#
# Usage:  ./scripts/dev.sh        (Ctrl-C stops whatever this script started)
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
STARTED_PIDS=()

cleanup() {
  if [ "${#STARTED_PIDS[@]}" -gt 0 ]; then
    echo "Stopping servers started by dev.sh ..."
    kill "${STARTED_PIDS[@]}" 2>/dev/null || true
  fi
}
trap cleanup EXIT INT TERM

# Alive = we got ANY HTTP response (even 404/500, or a slow Next.js compile).
alive() {
  local code
  # NOTE: do NOT append "|| echo 000" — curl already prints 000 via -w before
  # exiting non-zero on connection-refused, giving "000\n000" != "000" (true!).
  code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$1" 2>/dev/null || true)"
  [ -n "$code" ] && [ "$code" != "000" ]
}

# --- PostgreSQL (backend/.env DATABASE_URL port, Postgres.app on macOS) ----
# If Postgres is down the backend crashes on startup and :8000 refuses
# connections, exactly like the backend itself being down. Start the local
# Postgres.app cluster when present; harmless no-op on machines without it.
DB_PORT="$(grep -E '^DATABASE_URL=' "$ROOT/backend/.env" 2>/dev/null | grep -oE 'localhost:[0-9]+' | head -1 | cut -d: -f2)"
DB_PORT="${DB_PORT:-5433}"
if (echo >/dev/tcp/127.0.0.1/"$DB_PORT") 2>/dev/null; then
  echo "PostgreSQL already listening on :$DB_PORT"
else
  PG_CTL="/Applications/Postgres.app/Contents/Versions/latest/bin/pg_ctl"
  PG_DATA="$HOME/Library/Application Support/Postgres/var-18"
  if [ -x "$PG_CTL" ] && [ -d "$PG_DATA" ]; then
    echo "Starting PostgreSQL (Postgres.app) on :$DB_PORT ..."
    "$PG_CTL" -D "$PG_DATA" -l /tmp/postgres"$DB_PORT".log -o "-p $DB_PORT" start || true
    for _ in $(seq 1 15); do
      (echo >/dev/tcp/127.0.0.1/"$DB_PORT") 2>/dev/null && break
      sleep 1
    done
  else
    echo "WARNING: nothing on :$DB_PORT and no local Postgres.app cluster found;" >&2
    echo "         the backend will fail to start until PostgreSQL is running." >&2
  fi
fi

# --- Backend (:8000) -------------------------------------------------------
if alive http://localhost:8000/health; then
  echo "Backend already running at http://localhost:8000"
else
  UVICORN=""
  for cand in "$ROOT/backend/venv/bin/uvicorn" "$ROOT/backend/.venv/bin/uvicorn" "$ROOT/.venv/bin/uvicorn"; do
    if [ -x "$cand" ]; then UVICORN="$cand"; break; fi
  done
  if [ -z "$UVICORN" ]; then
    echo "ERROR: no uvicorn found. Create the backend venv first:" >&2
    echo "  cd backend && python3 -m venv venv && venv/bin/pip install -r requirements.txt" >&2
    exit 1
  fi
  echo "Starting backend on http://localhost:8000 (via $UVICORN) ..."
  (cd "$ROOT/backend" && "$UVICORN" app.main:app --reload --host 127.0.0.1 --port 8000) &
  STARTED_PIDS+=($!)

  for _ in $(seq 1 30); do
    alive http://localhost:8000/health && break
    sleep 1
  done
  if ! alive http://localhost:8000/health; then
    echo "ERROR: backend did not come up on :8000. Check PostgreSQL is running" >&2
    echo "(Postgres.app, DATABASE_URL in backend/.env) and the log above." >&2
    exit 1
  fi
  echo "Backend healthy at http://localhost:8000/health"
fi

# --- Frontend (:3000) ------------------------------------------------------
if alive http://localhost:3000/; then
  echo "Frontend already running at http://localhost:3000"
else
  if [ ! -d "$ROOT/frontend/node_modules" ]; then
    echo "Installing frontend dependencies (npm install) ..."
    (cd "$ROOT/frontend" && npm install) || exit 1
  fi
  echo "Starting frontend on http://localhost:3000 ..."
  (cd "$ROOT/frontend" && npm run dev) &
  STARTED_PIDS+=($!)
fi

echo ""
echo "App:     http://localhost:3000"
echo "Backend: http://localhost:8000/health"
echo "API docs:http://localhost:8000/api/docs"
echo ""
if [ "${#STARTED_PIDS[@]}" -eq 0 ]; then
  echo "Both servers were already running — nothing to start."
  exit 0
fi

# Block until Ctrl-C (trap kills the children) or a child dies.
wait "${STARTED_PIDS[@]}" 2>/dev/null
exit 0
