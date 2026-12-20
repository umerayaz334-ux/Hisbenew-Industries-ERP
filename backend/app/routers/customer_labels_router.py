"""Shared customer label batches; share tokens grant access to one batch only."""
import hashlib
import hmac
import re
import secrets
import sqlite3
from contextlib import closing, contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field

from ..config import APP_DATA_DIR, SECRET_KEY

router = APIRouter(tags=["customer-labels"])
DB_PATH = APP_DATA_DIR / "customer-labels.sqlite3"
MAX_PDF_BYTES = 10 * 1024 * 1024
PRIVATE = {"Cache-Control": "no-store", "Referrer-Policy": "no-referrer",
           "X-Content-Type-Options": "nosniff"}
Courier = Literal["", "UPS", "USPS", "FedEx", "DHL", "Royal Mail", "Other"]


class BatchCreate(BaseModel):
    title: str = Field(min_length=1, max_length=120)


class SlotUpdate(BaseModel):
    name: str | None = Field(default=None, max_length=160)
    address: str | None = Field(default=None, max_length=600)
    courier: Courier | None = None


@contextmanager
def db():
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(DB_PATH, timeout=20)) as connection:
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA foreign_keys = ON")
        connection.executescript("""
          CREATE TABLE IF NOT EXISTS batches (
            id TEXT PRIMARY KEY, title TEXT NOT NULL, scope TEXT NOT NULL,
            created TEXT NOT NULL, revoked INTEGER NOT NULL DEFAULT 0
          );
          CREATE TABLE IF NOT EXISTS slots (
            batch_id TEXT NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
            number INTEGER NOT NULL CHECK(number BETWEEN 1 AND 50),
            name TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '',
            courier TEXT NOT NULL DEFAULT '', pdf BLOB, filename TEXT,
            PRIMARY KEY(batch_id, number)
          );
        """)
        with connection:
            yield connection


def token_for(batch_id: str) -> str:
    signature = hmac.new(SECRET_KEY.encode(), ("customer-labels:" + batch_id).encode(),
                         hashlib.sha256).hexdigest()
    return batch_id + "." + signature


def get_scope(request: Request) -> str:
    user_id = getattr(request.state, "user_id", None)
    if user_id is None:
        raise HTTPException(401, "Sign in to the ERP to manage batches.")
    tenant_id = getattr(request.state, "tenant_id", None)
    return f"tenant:{tenant_id}" if tenant_id is not None else f"user:{user_id}"


def access_batch(connection, request: Request):
    token = request.headers.get("X-Label-Token", "")
    if not re.fullmatch(r"[a-f0-9]{32}\.[a-f0-9]{64}", token):
        raise HTTPException(404, "Invalid or unavailable batch link.")
    batch_id = token.split(".")[0]
    if not hmac.compare_digest(token, token_for(batch_id)):
        raise HTTPException(404, "Invalid or unavailable batch link.")
    batch = connection.execute(
        "SELECT * FROM batches WHERE id=? AND revoked=0", (batch_id,)
    ).fetchone()
    if batch is None:
        raise HTTPException(404, "Invalid or unavailable batch link.")
    return batch


def slot_number(number: int):
    if not 1 <= number <= 50:
        raise HTTPException(404, "Label number must be 01 to 50.")


def slots(connection, batch_id):
    rows = connection.execute(
        """SELECT number,name,address,courier,filename,pdf IS NOT NULL AS uploaded
           FROM slots WHERE batch_id=? ORDER BY number""", (batch_id,)
    ).fetchall()
    return [dict(row) for row in rows]


@router.get("/label-batches")
def list_batches(request: Request, response: Response):
    response.headers.update(PRIVATE)
    scope = get_scope(request)
    with db() as connection:
        rows = connection.execute(
            """SELECT b.id,b.title,b.created,
               (SELECT COUNT(*) FROM slots s WHERE s.batch_id=b.id AND s.pdf IS NOT NULL) AS uploaded
               FROM batches b WHERE b.scope=? AND b.revoked=0 ORDER BY b.created DESC""",
            (scope,),
        ).fetchall()
        return [{**dict(row), "token": token_for(row["id"])} for row in rows]


@router.post("/label-batches", status_code=201)
def create_batch(payload: BatchCreate, request: Request, response: Response):
    response.headers.update(PRIVATE)
    scope = get_scope(request)
    title = payload.title.strip()
    if not title:
        raise HTTPException(422, "Enter a batch name.")
    batch_id = secrets.token_hex(16)
    with db() as connection:
        connection.execute("INSERT INTO batches(id,title,scope,created) VALUES(?,?,?,?)",
                           (batch_id, title, scope, datetime.now(timezone.utc).isoformat()))
        connection.executemany("INSERT INTO slots(batch_id,number) VALUES(?,?)",
                               [(batch_id, number) for number in range(1, 51)])
    return {"id": batch_id, "title": title, "token": token_for(batch_id)}


@router.get("/public-labels/batch")
def read_batch(request: Request, response: Response):
    response.headers.update(PRIVATE)
    with db() as connection:
        batch = access_batch(connection, request)
        return {"title": batch["title"], "slots": slots(connection, batch["id"])}


@router.patch("/public-labels/slots/{number}")
def update_slot(number: int, payload: SlotUpdate, request: Request, response: Response):
    response.headers.update(PRIVATE)
    slot_number(number)
    with db() as connection:
        batch = access_batch(connection, request)
        values = payload.model_dump(exclude_unset=True, exclude_none=True)
        if values:
            columns = ", ".join(f"{field}=?" for field in values)
            connection.execute(f"UPDATE slots SET {columns} WHERE batch_id=? AND number=?",
                               (*[value.strip() for value in values.values()], batch["id"], number))
        return slots(connection, batch["id"])[number - 1]


@router.put("/public-labels/slots/{number}/pdf")
async def upload_pdf(number: int, request: Request, response: Response):
    response.headers.update(PRIVATE)
    slot_number(number)
    with db() as connection:
        batch_id = access_batch(connection, request)["id"]
    if request.headers.get("Content-Type", "").split(";")[0].lower() != "application/pdf":
        raise HTTPException(415, "Only PDF labels are accepted.")
    if request.headers.get("Content-Length", "").isdigit() and int(request.headers["Content-Length"]) > MAX_PDF_BYTES:
        raise HTTPException(413, "PDF must be 10 MB or smaller.")
    content = bytearray()
    async for chunk in request.stream():
        if len(content) + len(chunk) > MAX_PDF_BYTES:
            raise HTTPException(413, "PDF must be 10 MB or smaller.")
        content.extend(chunk)
    if not content.startswith(b"%PDF-") or b"%%EOF" not in content[-2048:]:
        raise HTTPException(422, "This file is not a valid PDF.")
    filename = f"{number:02d}.pdf"
    with db() as connection:
        access_batch(connection, request)
        connection.execute("UPDATE slots SET pdf=?,filename=? WHERE batch_id=? AND number=?",
                           (bytes(content), filename, batch_id, number))
        return slots(connection, batch_id)[number - 1]


@router.get("/public-labels/slots/{number}/pdf")
def get_pdf(number: int, request: Request):
    slot_number(number)
    with db() as connection:
        batch = access_batch(connection, request)
        row = connection.execute("SELECT pdf FROM slots WHERE batch_id=? AND number=?",
                                 (batch["id"], number)).fetchone()
        if row is None or row["pdf"] is None:
            raise HTTPException(404, "No PDF uploaded for this label.")
        return Response(content=row["pdf"], media_type="application/pdf",
                        headers={**PRIVATE, "Content-Disposition": f'attachment; filename="{number:02d}.pdf"'})

