from collections import defaultdict, deque
from pathlib import Path
from threading import Lock
from time import monotonic
import secrets

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel

router = APIRouter()
folder = Path(__file__).resolve().parents[2] / "private-costing"
attempts = defaultdict(deque)
lock = Lock()


class Access(BaseModel):
    pin: str


@router.post("/costing/open", include_in_schema=False)
def costing(body: Access, request: Request):
    host = request.client.host if request.client else "unknown"
    with lock:
        now = monotonic()
        for key in list(attempts):
            if attempts[key][-1] < now - 300:
                del attempts[key]
        history = attempts[host]
        while history and history[0] < now - 300:
            history.popleft()
        if len(history) >= 5:
            raise HTTPException(429, "Wait five minutes and try again.")
        history.append(now)
        path = folder / "access"
        if not path.exists():
            raise HTTPException(503, "Report unavailable.")
        expected = path.read_bytes().strip()
        if not expected or not secrets.compare_digest(body.pin.encode(), expected):
            raise HTTPException(403, "Incorrect PIN.")
        del attempts[host]
    return JSONResponse({"ready": False}, headers={"Cache-Control": "no-store"})
