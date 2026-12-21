"""Shared customer label batches; share tokens grant access to one batch only."""
import base64
import hashlib
import math
import hmac
import os
import re
import secrets
import sqlite3
import threading
from contextlib import closing, contextmanager
from datetime import datetime, timezone
from io import BytesIO
from zipfile import ZipFile
from openpyxl import load_workbook
from typing import Literal

from fastapi import APIRouter, HTTPException, Request, Response, UploadFile, File, Form, Query
from pydantic import BaseModel, Field

from ..config import APP_DATA_DIR, SECRET_KEY

router = APIRouter(tags=["customer-labels"])
DB_PATH = APP_DATA_DIR / "customer-labels.sqlite3"
MAX_PDF_BYTES = 10 * 1024 * 1024
PDF_PREVIEW_LOCK = threading.Lock()
HISTORY_PIN = os.environ.get("LABEL_HISTORY_PIN", "0000")
PRIVATE = {"Cache-Control": "no-store", "Referrer-Policy": "no-referrer",
           "X-Content-Type-Options": "nosniff"}
Courier = Literal["", "UPS", "USPS", "FedEx", "DHL", "Royal Mail", "Other"]


class SlotUpdate(BaseModel):
    name: str | None = Field(default=None, max_length=160)
    address: str | None = Field(default=None, max_length=600)
    courier: Courier | None = None
    company: str | None = Field(default=None, max_length=240)
    city_state: str | None = Field(default=None, max_length=160)
    zip_code: str | None = Field(default=None, max_length=30)
    address_check: str | None = Field(default=None, max_length=240)
    notes: str | None = Field(default=None, max_length=1000)

class ImportRow(SlotUpdate):
    number: int = Field(ge=1)


class BatchCreate(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    rows: list[ImportRow] = Field(default_factory=list)


class SlotMove(BaseModel):
    source: int = Field(ge=1)
    target: int = Field(ge=1)


class ActivityEvent(BaseModel):
    action: Literal["site_entered", "site_left", "pdf_previewed", "pdf_downloaded", "pdf_opened",
                    "pdf_preview_requested", "pdf_download_requested", "pdf_preview_closed",
                    "pdf_preview_failed", "pdf_download_failed", "filter_status", "filter_courier",
                    "search_used", "search_cleared", "edit_enabled", "edit_disabled", "list_refreshed",
                    "history_opened", "history_closed", "link_copied", "bulk_upload_started",
                    "bulk_upload_finished", "upload_failed"]
    row_number: int | None = Field(default=None, ge=1)
    detail: str | None = Field(default=None, max_length=200)
    event_id: str | None = Field(default=None, max_length=80)


ROW_ACTIVITY = {"pdf_previewed", "pdf_downloaded", "pdf_opened", "pdf_preview_requested",
                "pdf_download_requested", "pdf_preview_closed", "pdf_preview_failed",
                "pdf_download_failed", "upload_failed"}
ACTIVITY_GROUPS = {
    "visits": ("site_entered", "site_left"),
    "pdf": ("pdf_previewed", "pdf_downloaded", "pdf_opened", "pdf_preview_requested",
            "pdf_download_requested", "pdf_preview_closed", "pdf_preview_failed", "pdf_download_failed"),
    "changes": ("field_updated", "row_moved", "row_added", "row_deleted", "edit_enabled", "edit_disabled"),
    "uploads": ("pdf_uploaded", "pdf_replaced", "bulk_upload_started", "bulk_upload_finished", "upload_failed"),
    "navigation": ("filter_status", "filter_courier", "search_used", "search_cleared", "list_refreshed",
                   "history_opened", "history_closed", "link_copied"),
}


EXTRA_FIELDS = ("company", "city_state", "zip_code", "address_check", "notes")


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
          CREATE TABLE IF NOT EXISTS label_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS slots (
            batch_id TEXT NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
            number INTEGER NOT NULL,
            name TEXT NOT NULL DEFAULT '', company TEXT NOT NULL DEFAULT '',
            address TEXT NOT NULL DEFAULT '', city_state TEXT NOT NULL DEFAULT '', zip_code TEXT NOT NULL DEFAULT '',
            address_check TEXT NOT NULL DEFAULT '', courier TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
            pdf BLOB, filename TEXT, PRIMARY KEY(batch_id, number)
          );
        """)
        sql_row = connection.execute("SELECT sql FROM sqlite_master WHERE type=? AND name=?", ("table", "slots")).fetchone()
        if sql_row and "BETWEEN 1 AND 50" in (sql_row["sql"] or ""):
            connection.execute("""CREATE TABLE slots_dynamic (
              batch_id TEXT NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
              number INTEGER NOT NULL, name TEXT NOT NULL DEFAULT '', company TEXT NOT NULL DEFAULT '',
              address TEXT NOT NULL DEFAULT '', city_state TEXT NOT NULL DEFAULT '', zip_code TEXT NOT NULL DEFAULT '',
              address_check TEXT NOT NULL DEFAULT '', courier TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
              pdf BLOB, filename TEXT, PRIMARY KEY(batch_id,number))""")
            old_columns = {row["name"] for row in connection.execute("PRAGMA table_info(slots)")}
            copy_fields = ["batch_id", "number", "name", "company", "address", "city_state", "zip_code", "address_check", "courier", "pdf", "filename"]
            select_fields = [field if field in old_columns else "'' AS " + field for field in copy_fields]
            connection.execute("INSERT INTO slots_dynamic (" + ",".join(copy_fields) + ") SELECT " + ",".join(select_fields) + " FROM slots WHERE TRIM(name)<>'' OR TRIM(company)<>'' OR TRIM(address)<>'' OR TRIM(city_state)<>'' OR TRIM(zip_code)<>'' OR TRIM(address_check)<>'' OR TRIM(courier)<>'' OR pdf IS NOT NULL")
            connection.execute("DROP TABLE slots")
            connection.execute("ALTER TABLE slots_dynamic RENAME TO slots")
        existing = {row["name"] for row in connection.execute("PRAGMA table_info(slots)")}
        connection.execute("""CREATE TABLE IF NOT EXISTS label_audit (
          id INTEGER PRIMARY KEY AUTOINCREMENT, batch_id TEXT NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
          actor TEXT NOT NULL, action TEXT NOT NULL, row_number INTEGER, field TEXT, old_value TEXT, new_value TEXT,
          created TEXT NOT NULL)""")
        connection.execute("""CREATE TABLE IF NOT EXISTS label_activity_keys (
          batch_id TEXT NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
          event_id TEXT NOT NULL, PRIMARY KEY(batch_id,event_id))""")
        if set(EXTRA_FIELDS) - existing:
            with connection:
                connection.execute("BEGIN IMMEDIATE")
                existing = {row["name"] for row in connection.execute("PRAGMA table_info(slots)")}
                for field in EXTRA_FIELDS:
                    if field not in existing:
                        connection.execute(f"ALTER TABLE slots ADD COLUMN {field} TEXT NOT NULL DEFAULT ''")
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
    if number < 1:
        raise HTTPException(404, "Invalid label number.")


def actor_name(request: Request) -> str:
    actor = request.headers.get("X-Label-User", "").strip()
    if not actor or len(actor) > 80:
        raise HTTPException(400, "Enter your name before editing this shipping list.")
    return actor


def audit(connection, batch_id, actor, action, row_number=None, field=None, old_value=None, new_value=None):
    connection.execute(
        "INSERT INTO label_audit(batch_id,actor,action,row_number,field,old_value,new_value,created) VALUES(?,?,?,?,?,?,?,?)",
        (batch_id, actor, action, row_number, field, old_value, new_value, datetime.now(timezone.utc).isoformat())
    )


def slots(connection, batch_id):
    rows = connection.execute(
        """SELECT number,name,company,address,city_state,zip_code,address_check,courier,notes,filename,pdf IS NOT NULL AS uploaded
           FROM slots WHERE batch_id=? ORDER BY number""", (batch_id,)
    ).fetchall()
    return [dict(row) for row in rows]


@router.get("/public-labels/default")
def public_default(response: Response):
    response.headers.update(PRIVATE)
    with db() as connection:
        row = connection.execute("SELECT b.id FROM label_settings c JOIN batches b ON b.id=c.value WHERE c.key='public_default' AND b.revoked=0").fetchone()
        if row is None:
            raise HTTPException(404, "No public list published yet.")
        return {"token": token_for(row["id"])}


@router.post("/label-batches/publish-default")
def publish_default(request: Request, response: Response):
    response.headers.update(PRIVATE)
    scope = get_scope(request)
    with db() as connection:
        batch = access_batch(connection, request)
        if batch["scope"] != scope:
            raise HTTPException(403, "Only the batch owner can publish this list.")
        connection.execute("INSERT INTO label_settings(key,value) VALUES('public_default',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", (batch["id"],))
        return {"published": True}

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
    if len({row.number for row in payload.rows}) != len(payload.rows):
        raise HTTPException(422, "Customer list contains duplicate row numbers.")
    batch_id = secrets.token_hex(16)
    with db() as connection:
        connection.execute("INSERT INTO batches(id,title,scope,created) VALUES(?,?,?,?)",
                           (batch_id, title, scope, datetime.now(timezone.utc).isoformat()))
        for row in payload.rows:
            values = row.model_dump(exclude_none=True, exclude={"number"})
            if values:
                columns = ", ".join(f"{field}=?" for field in values)
                connection.execute(f"INSERT INTO slots(batch_id,number,{', '.join(values.keys())}) VALUES(?,?,{','.join('?' for _ in values)})",
                                   (batch_id, row.number, *[value.strip() for value in values.values()]))
    return {"id": batch_id, "title": title, "token": token_for(batch_id)}


def rows_from_workbook(content: bytes):
    # Limit both the upload and decompressed size before parsing arbitrary XLSX.
    try:
        with ZipFile(BytesIO(content)) as archive:
            if sum(info.file_size for info in archive.infolist()) > 25 * 1024 * 1024:
                raise ValueError("Workbook is too large.")
        workbook = load_workbook(BytesIO(content), read_only=True, data_only=True)
        try:
            sheet = workbook["Dispatch List"] if "Dispatch List" in workbook.sheetnames else workbook.active
            aliases = {
                "no.": "number", "no": "number", "number": "number",
                "customer name": "name", "name": "name", "company / note": "company",
                "company": "company", "street address": "address", "address": "address",
                "city & state": "city_state", "city/state": "city_state", "zip code": "zip_code",
                "zip": "zip_code", "address check": "address_check", "courier": "courier",
            }
            mapping, result = None, []
            for row in sheet.iter_rows(max_row=min(sheet.max_row or 1000, 1000), max_col=min(sheet.max_column or 30, 30)):
                values = [str(cell.value).strip() if cell.value is not None else "" for cell in row]
                if mapping is None:
                    found = {aliases[v.lower()]: i for i, v in enumerate(values) if v.lower() in aliases}
                    if "number" in found and "name" in found:
                        mapping = found
                    continue
                if not values[mapping["number"]]:
                    continue
                if not values[mapping["number"]].isdigit():
                    raise ValueError("Each customer needs a positive row number.")
                item = {"number": int(values[mapping["number"]])}
                for field, index in mapping.items():
                    if field == "number":
                        continue
                    value = values[index]
                    if field == "zip_code" and value.isdigit() and len(value) < 5:
                        value = value.zfill(5)
                    item[field] = value
                result.append(ImportRow(**item))
            if not result:
                raise ValueError("No numbered customer rows found. Include No. and Customer name headers.")
            return result
        finally:
            workbook.close()
    except Exception as exc:
        raise HTTPException(422, f"Cannot import workbook: {exc}") from None


@router.post("/label-batches/import", status_code=201)
async def import_workbook(request: Request, response: Response, title: str = Form(...), workbook: UploadFile = File(...)):
    get_scope(request)
    content = await workbook.read(2 * 1024 * 1024 + 1)
    if len(content) > 2 * 1024 * 1024 or not (workbook.filename or "").lower().endswith(".xlsx"):
        raise HTTPException(422, "Select an Excel .xlsx workbook up to 2 MB.")
    return create_batch(BatchCreate(title=title, rows=rows_from_workbook(content)), request, response)


@router.post("/public-labels/move")
def move_slot(payload: SlotMove, request: Request, response: Response):
    response.headers.update(PRIVATE)
    source, target = payload.source, payload.target
    with db() as connection:
        connection.execute("BEGIN IMMEDIATE")
        batch_id = access_batch(connection, request)["id"]
        actor = actor_name(request)
        if source != target:
            source_row = connection.execute(
                "SELECT 1 FROM slots WHERE batch_id=? AND number=?", (batch_id, source)
            ).fetchone()
            if source_row is None:
                raise HTTPException(404, "Source row does not exist.")
            target_row = connection.execute(
                "SELECT 1 FROM slots WHERE batch_id=? AND number=?", (batch_id, target)
            ).fetchone()
            if target_row is not None:
                connection.execute(
                    "UPDATE slots SET number=-1 WHERE batch_id=? AND number=?", (batch_id, source)
                )
                connection.execute(
                    "UPDATE slots SET number=?, filename=CASE WHEN pdf IS NULL THEN filename ELSE printf('%02d.pdf',?) END WHERE batch_id=? AND number=?",
                    (source, source, batch_id, target)
                )
                connection.execute(
                    "UPDATE slots SET number=?, filename=CASE WHEN pdf IS NULL THEN filename ELSE printf('%02d.pdf',?) END WHERE batch_id=? AND number=-1",
                    (target, target, batch_id)
                )
            else:
                connection.execute(
                    "UPDATE slots SET number=?, filename=CASE WHEN pdf IS NULL THEN filename ELSE printf('%02d.pdf',?) END WHERE batch_id=? AND number=?",
                    (target, target, batch_id, source)
                )
            audit(connection, batch_id, actor, "row_moved", source, "row", str(source), str(target))
        return {"slots": slots(connection, batch_id)}


@router.get("/public-labels/batch")
def read_batch(request: Request, response: Response):
    response.headers.update(PRIVATE)
    with db() as connection:
        batch = access_batch(connection, request)
        return {"title": batch["title"], "slots": slots(connection, batch["id"])}


@router.post("/public-labels/activity", status_code=201)
def record_activity(payload: ActivityEvent, request: Request, response: Response):
    """Record named visits and read-only PDF actions from the shared workspace."""
    response.headers.update(PRIVATE)
    with db() as connection:
        batch_id = access_batch(connection, request)["id"]
        actor = actor_name(request)
        if (payload.action in ROW_ACTIVITY) != (payload.row_number is not None):
            raise HTTPException(422, "A row activity must include its label number; general activity must not.")
        if payload.event_id:
            inserted = connection.execute("INSERT OR IGNORE INTO label_activity_keys(batch_id,event_id) VALUES(?,?)",
                                          (batch_id, payload.event_id))
            if inserted.rowcount == 0:
                return {"recorded": True}
        audit(connection, batch_id, actor, payload.action, payload.row_number, new_value=payload.detail)
        return {"recorded": True}


def require_history_pin(request: Request):
    supplied_pin = request.headers.get("X-Label-History-Pin", "")
    if not hmac.compare_digest(supplied_pin.encode(), HISTORY_PIN.encode()):
        raise HTTPException(403, "Incorrect history PIN.")


def history_people(connection, batch_id):
    # All people ever recorded in this batch; independent of timeline filters/pagination.
    # SQLite's single MAX selects the display name from the newest matching event.
    return [row["actor"].strip() for row in connection.execute(
        """SELECT actor, MAX(id) AS latest_id FROM label_audit
           WHERE batch_id=? AND trim(actor)<>''
           GROUP BY lower(trim(actor)) ORDER BY actor COLLATE NOCASE""", (batch_id,)
    ).fetchall()]


@router.get("/public-labels/history/people")
def label_history_people(request: Request, response: Response):
    response.headers.update(PRIVATE)
    require_history_pin(request)
    with db() as connection:
        batch_id = access_batch(connection, request)["id"]
        return {"people": history_people(connection, batch_id)}


@router.get("/public-labels/history")
def label_history(request: Request, response: Response, actor: str = "", actor_exact: bool = False,
                  category: str = "", row_number: int | None = Query(None, ge=1),
                  before: int | None = Query(None, ge=1), limit: int = Query(100, ge=1, le=500)):
    response.headers.update(PRIVATE)
    require_history_pin(request)
    with db() as connection:
        batch_id = access_batch(connection, request)["id"]
        query = "SELECT id,actor,action,row_number,field,old_value,new_value,created FROM label_audit WHERE batch_id=?"
        args = [batch_id]
        if actor.strip():
            query += " AND lower(trim(actor))=lower(?)" if actor_exact else " AND instr(lower(actor),lower(?))>0"
            args.append(actor.strip())
        if category in ACTIVITY_GROUPS:
            actions = ACTIVITY_GROUPS[category]
            query += " AND action IN (" + ",".join("?" for _ in actions) + ")"
            args.extend(actions)
        if row_number is not None:
            query += " AND row_number=?"
            args.append(row_number)
        if before is not None:
            query += " AND id<?"
            args.append(before)
        query += " ORDER BY id DESC LIMIT ?"
        args.append(limit+1)
        rows = [dict(row) for row in connection.execute(query, args).fetchall()]
        return {"entries": rows[:limit], "next_before": rows[limit-1]["id"] if len(rows)>limit else None,
                "people": history_people(connection, batch_id)}


@router.post("/public-labels/rows")
def add_row(request: Request, response: Response):
    response.headers.update(PRIVATE)
    with db() as connection:
        batch_id = access_batch(connection, request)["id"]
        actor = actor_name(request)
        number = connection.execute("SELECT COALESCE(MAX(number),0)+1 FROM slots WHERE batch_id=?", (batch_id,)).fetchone()[0]
        connection.execute("INSERT INTO slots(batch_id,number) VALUES(?,?)", (batch_id, number))
        audit(connection, batch_id, actor, "row_added", number, None, None, "Row " + str(number))
        return {"number": number}

@router.delete("/public-labels/slots/{number}")
def delete_row(number: int, request: Request, response: Response):
    response.headers.update(PRIVATE)
    slot_number(number)
    with db() as connection:
        batch_id = access_batch(connection, request)["id"]
        actor = actor_name(request)
        connection.execute("DELETE FROM slots WHERE batch_id=? AND number=?", (batch_id, number))
        audit(connection, batch_id, actor, "row_deleted", number, None, "Existing row", "Deleted")
        return {"deleted": True}
@router.patch("/public-labels/slots/{number}")
def update_slot(number: int, payload: SlotUpdate, request: Request, response: Response):
    response.headers.update(PRIVATE)
    slot_number(number)
    with db() as connection:
        batch = access_batch(connection, request)
        actor = actor_name(request)
        values = payload.model_dump(exclude_unset=True, exclude_none=True)
        if values:
            previous = connection.execute("SELECT * FROM slots WHERE batch_id=? AND number=?", (batch["id"], number)).fetchone()
            columns = ", ".join(f"{field}=?" for field in values)
            connection.execute(f"UPDATE slots SET {columns} WHERE batch_id=? AND number=?",
                               (*[value.strip() for value in values.values()], batch["id"], number))
            for field, value in values.items():
                old = previous[field] if previous else ""
                new = value.strip()
                if str(old or "") != str(new or ""):
                    audit(connection, batch["id"], actor, "field_updated", number, field, old, new)
        return next((row for row in slots(connection, batch["id"]) if row["number"] == number), {"number": number})


@router.put("/public-labels/slots/{number}/pdf")
async def upload_pdf(number: int, request: Request, response: Response, only_missing: bool = False):
    response.headers.update(PRIVATE)
    slot_number(number)
    with db() as connection:
        batch_id = access_batch(connection, request)["id"]
        actor = actor_name(request)
        if only_missing and (lambda row: row is not None and row["pdf"] is not None)(connection.execute("SELECT pdf FROM slots WHERE batch_id=? AND number=?", (batch_id, number)).fetchone()):
            return {"number": number, "uploaded": True, "skipped": True}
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
        connection.execute("BEGIN IMMEDIATE")
        access_batch(connection, request)
        previous = connection.execute("SELECT filename,pdf IS NOT NULL AS uploaded FROM slots WHERE batch_id=? AND number=?", (batch_id, number)).fetchone()
        skipped = bool(only_missing and previous is not None and previous["uploaded"])
        if not skipped:
            connection.execute("INSERT INTO slots(batch_id,number,pdf,filename) VALUES(?,?,?,?) ON CONFLICT(batch_id,number) DO UPDATE SET pdf=excluded.pdf, filename=excluded.filename",
              (batch_id, number, bytes(content), filename))
            replaced = previous is not None and previous["uploaded"]
            audit(connection, batch_id, actor, "pdf_replaced" if replaced else "pdf_uploaded", number, "pdf", previous["filename"] if replaced else None, filename)
        row = connection.execute("SELECT number,name,company,address,city_state,zip_code,address_check,courier,notes,filename,pdf IS NOT NULL AS uploaded FROM slots WHERE batch_id=? AND number=?", (batch_id,number)).fetchone()
        return {**dict(row), "skipped": skipped}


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


@router.get("/public-labels/slots/{number}/preview")
def render_pdf_preview(number: int, request: Request, response: Response,
                       page: int = Query(1, ge=1), fit: Literal["page", "label"] = "label"):
    """Render a bounded, read-only image so mobile browsers need no native PDF viewer."""
    response.headers.update(PRIVATE)
    slot_number(number)
    with db() as connection:
        batch = access_batch(connection, request)
        row = connection.execute("SELECT pdf FROM slots WHERE batch_id=? AND number=?",
                                 (batch["id"], number)).fetchone()
        if row is None or row["pdf"] is None:
            raise HTTPException(404, "No PDF uploaded for this label.")
        pdf_bytes = row["pdf"]

    try:
        import pypdfium2 as pdfium
        from PIL import Image, ImageChops

        # PDFium's native API is not thread-safe across parallel rendering calls.
        with PDF_PREVIEW_LOCK:
            document = pdfium.PdfDocument(pdf_bytes)
            try:
                page_count = len(document)
                if page > page_count:
                    raise HTTPException(404, "PDF page not found.")
                pdf_page = document[page-1]
                try:
                    width, height = pdf_page.get_size()
                    if not all(math.isfinite(v) and v > 0 for v in (width, height)):
                        raise ValueError("Invalid PDF page dimensions")
                    scale = min(2.5, 1800 / max(width, height))
                    bitmap = pdf_page.render(scale=scale, fill_color=(255, 255, 255, 255))
                    try:
                        image = bitmap.to_pil().convert("RGB").copy()
                    finally:
                        bitmap.close()
                finally:
                    pdf_page.close()
            finally:
                document.close()

        # Label fit trims only the surrounding white space in the preview.
        # The original PDF and full-page preview are unchanged.
        if fit == "label":
            difference = ImageChops.difference(image, Image.new("RGB", image.size, "white"))
            bounds = difference.convert("L").point(lambda value: 255 if value > 8 else 0).getbbox()
            if bounds:
                pad = max(18, round(max(image.size)*0.015))
                left, top, right, bottom = bounds
                image = image.crop((max(0,left-pad),max(0,top-pad),
                                    min(image.width,right+pad),min(image.height,bottom+pad)))
        stream = BytesIO()
        image.save(stream, format="PNG")
        return {"page": page, "pages": page_count, "width": image.width, "height": image.height,
                "image": base64.b64encode(stream.getvalue()).decode("ascii")}
    except HTTPException:
        raise
    except Exception as error:
        raise HTTPException(422, "Unable to render this PDF. Open or download the original instead.") from error
