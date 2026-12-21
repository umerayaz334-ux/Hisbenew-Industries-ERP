import base64
import io
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi import FastAPI, Request
from fastapi.testclient import TestClient
from pypdf import PdfWriter
from openpyxl import Workbook

from app.routers import customer_labels_router as labels


class CustomerLabelsTest(unittest.TestCase):
    def test_shared_batches_and_private_pdfs(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(labels, "DB_PATH", Path(folder) / "labels.sqlite3"):
            app = FastAPI()
            app.include_router(labels.router)

            @app.middleware("http")
            async def test_staff(request: Request, call_next):
                if request.headers.get("Authorization") == "Bearer staff":
                    request.state.user_id = 1
                    request.state.tenant_id = 20
                if request.headers.get("Authorization") == "Bearer other-tenant":
                    request.state.user_id = 2
                    request.state.tenant_id = 21
                return await call_next(request)

            client = TestClient(app)
            self.assertEqual(client.post("/label-batches", json={"title":"Test"}).status_code, 401)
            staff = {"Authorization": "Bearer staff"}
            created = client.post("/label-batches", json={"title":"Customer A"}, headers=staff)
            self.assertEqual(created.status_code, 201)
            share = {"X-Label-Token": created.json()["token"], "X-Label-User": "Test User"}
            other = client.post("/label-batches", json={"title":"Customer B"}, headers=staff).json()
            other_share = {"X-Label-Token": other["token"]}
            self.assertEqual(client.get("/public-labels/default").status_code, 404)
            self.assertEqual(client.post("/label-batches/publish-default", headers=share).status_code, 401)
            self.assertEqual(client.post("/label-batches/publish-default", headers={**share,"Authorization":"Bearer other-tenant"}).status_code, 403)
            published = client.post("/label-batches/publish-default",headers={**share,**staff})
            self.assertTrue(published.json()["published"])
            self.assertEqual(client.get("/public-labels/default").json()["token"],share["X-Label-Token"])
            self.assertEqual(client.get("/label-batches", headers={"Authorization":"Bearer other-tenant"}).json(), [])
            self.assertEqual(len(client.get("/label-batches", headers=staff).json()), 2)
            data = client.get("/public-labels/batch", headers=share).json()
            self.assertEqual(data["slots"], [])
            self.assertEqual(client.get("/public-labels/batch").status_code, 404)
            self.assertEqual(client.get("/public-labels/batch", headers={"X-Label-Token": share["X-Label-Token"][:-1] + ("0" if share["X-Label-Token"][-1] != "0" else "1")}).status_code, 404)
            self.assertEqual(client.patch("/public-labels/slots/0", json={"name":"Invalid"}, headers=share).status_code, 404)
            added = client.post("/public-labels/rows", headers=share)
            self.assertEqual(added.json()["number"], 1)
            updated = client.patch("/public-labels/slots/1", json={"name":"Example","address":"Test address","courier":"USPS"}, headers=share)
            self.assertEqual(updated.json()["courier"], "USPS")
            writer = PdfWriter()
            writer.add_blank_page(width=288, height=432)
            buffer = io.BytesIO()
            writer.write(buffer)
            pdf = buffer.getvalue()
            upload_headers = {**share, "Content-Type":"application/pdf"}
            self.assertEqual(client.put("/public-labels/slots/1/pdf", content=b"invalid", headers=upload_headers).status_code, 422)
            self.assertEqual(client.put("/public-labels/slots/1/pdf", content=pdf, headers=upload_headers).status_code, 200)
            result = client.get("/public-labels/slots/1/pdf", headers=share)
            self.assertEqual(result.content, pdf)
            alternative_writer = PdfWriter()
            alternative_writer.add_blank_page(width=300, height=440)
            alternative = io.BytesIO()
            alternative_writer.write(alternative)
            skipped = client.put("/public-labels/slots/1/pdf?only_missing=true", content=alternative.getvalue(), headers=upload_headers)
            self.assertTrue(skipped.json()["skipped"])
            self.assertEqual(client.get("/public-labels/slots/1/pdf", headers=share).content, pdf)
            preview = client.get("/public-labels/slots/1/preview?fit=page", headers=share)
            self.assertEqual(preview.status_code, 200)
            data = preview.json()
            self.assertEqual(data["page"], 1)
            self.assertEqual(data["pages"], 1)
            self.assertTrue(base64.b64decode(data["image"]).startswith(b"\x89PNG\r\n\x1a\n"))
            self.assertLessEqual(max(data["width"], data["height"]), 1801)
            self.assertEqual(client.get("/public-labels/slots/1/preview?page=2", headers=share).status_code, 404)
            self.assertEqual(client.get("/public-labels/slots/1/preview", headers=other_share).status_code, 404)
            self.assertEqual(client.get("/public-labels/slots/1/preview").status_code, 404)

            inserted = client.put("/public-labels/slots/2/pdf?only_missing=true", content=alternative.getvalue(), headers=upload_headers)
            self.assertFalse(inserted.json()["skipped"])
            self.assertEqual(client.get("/public-labels/slots/2/pdf", headers=share).content, alternative.getvalue())
            replaced = client.put("/public-labels/slots/1/pdf", content=alternative.getvalue(), headers=upload_headers)
            self.assertEqual(replaced.status_code, 200)
            self.assertEqual(client.get("/public-labels/slots/1/pdf", headers=share).content, alternative.getvalue())
            self.assertEqual(result.headers["cache-control"], "no-store")
            self.assertEqual(client.get("/public-labels/slots/1/pdf", headers=other_share).status_code, 404)
            self.assertEqual(client.get("/public-labels/slots/1/pdf").status_code, 404)
            self.assertEqual(client.get("/public-labels/batch", headers=other_share).json()["slots"], [])
            self.assertEqual(client.get("/public-labels/batch", headers=share).json()["slots"][0]["uploaded"], 1)
            self.assertEqual(client.post("/public-labels/activity", headers=share, json={"action":"site_entered"}).status_code, 201)
            self.assertEqual(client.post("/public-labels/activity", headers=share, json={"action":"pdf_previewed", "row_number":1}).status_code, 201)
            self.assertEqual(client.post("/public-labels/activity", headers=share, json={"action":"pdf_downloaded", "row_number":1}).status_code, 201)
            self.assertEqual(client.post("/public-labels/activity", headers=share, json={"action":"pdf_opened", "row_number":1}).status_code, 201)
            self.assertEqual(client.post("/public-labels/activity", headers=share, json={"action":"pdf_downloaded"}).status_code, 422)
            self.assertEqual(client.post("/public-labels/activity", headers=share, json={"action":"site_entered", "row_number":1}).status_code, 422)
            self.assertEqual(client.post("/public-labels/activity", headers=other_share, json={"action":"site_entered"}).status_code, 400)
            self.assertEqual(client.post("/public-labels/activity", json={"action":"site_entered"}).status_code, 404)
            self.assertEqual(client.post("/public-labels/activity", headers=share, json={"action":"row_deleted", "row_number":1}).status_code, 422)
            self.assertEqual(client.get("/public-labels/history", headers=share).status_code, 403)
            self.assertEqual(client.get("/public-labels/history", headers={**share,"X-Label-History-Pin":"1234"}).status_code, 403)
            history = client.get("/public-labels/history?actor=Test%20User", headers={**share,"X-Label-History-Pin":"0000"}).json()["entries"]
            self.assertTrue(all(event["actor"] == "Test User" and event["created"] for event in history))
            self.assertEqual([event["action"] for event in history[:4]], ["pdf_opened", "pdf_downloaded", "pdf_previewed", "site_entered"])
            self.assertEqual(history[1]["row_number"], 1)
            event = {"action":"filter_status", "detail":"Missing", "event_id":"filter-test-1"}
            self.assertEqual(client.post("/public-labels/activity", headers=share, json=event).status_code, 201)
            self.assertEqual(client.post("/public-labels/activity", headers=share, json=event).status_code, 201)
            self.assertEqual(client.post("/public-labels/activity", headers=share, json={"action":"pdf_download_requested", "row_number":1}).status_code, 201)
            navigation = client.get("/public-labels/history?actor=Test&category=navigation", headers={**share,"X-Label-History-Pin":"0000"}).json()["entries"]
            self.assertEqual(len(navigation), 1)
            self.assertEqual(navigation[0]["new_value"], "Missing")
            page = client.get("/public-labels/history?category=pdf&row_number=1&limit=1", headers={**share,"X-Label-History-Pin":"0000"}).json()
            self.assertEqual(page["entries"][0]["action"], "pdf_download_requested")
            self.assertIsNotNone(page["next_before"])
            page2 = client.get("/public-labels/history?category=pdf&row_number=1&limit=1&before="+str(page["next_before"]), headers={**share,"X-Label-History-Pin":"0000"}).json()
            self.assertNotEqual(page["entries"][0]["id"], page2["entries"][0]["id"])
            history_headers = {**share, "X-Label-History-Pin":"0000"}
            self.assertEqual(client.get("/public-labels/history/people", headers=share).status_code, 403)
            self.assertEqual(client.get("/public-labels/history/people", headers=history_headers).json()["people"], ["Test User"])
            self.assertEqual(client.post("/public-labels/activity", headers={**share,"X-Label-User":"Test User Two"}, json={"action":"site_entered"}).status_code, 201)
            self.assertEqual(client.post("/public-labels/activity", headers={**share,"X-Label-User":"test user"}, json={"action":"site_entered"}).status_code, 201)
            people = client.get("/public-labels/history/people", headers=history_headers).json()["people"]
            self.assertEqual([person.lower() for person in people], ["test user","test user two"])
            exact = client.get("/public-labels/history?actor=Test%20User&actor_exact=true&limit=1", headers=history_headers).json()
            self.assertEqual(exact["entries"][0]["actor"].lower(), "test user")
            self.assertEqual([person.lower() for person in exact["people"]], ["test user","test user two"])
            self.assertEqual(client.get("/public-labels/history/people", headers={**other_share,"X-Label-History-Pin":"0000"}).json()["people"], [])
            self.assertEqual(sum(event["action"] == "pdf_uploaded" for event in history), 2)
            self.assertEqual(sum(event["action"] == "pdf_replaced" for event in history), 1)
            self.assertEqual(client.get("/public-labels/history", headers={**other_share,"X-Label-History-Pin":"0000"}).json()["entries"], [])
            book = Workbook()
            sheet = book.active
            sheet.title = "Dispatch List"
            sheet.append(["Dispatch List"])
            sheet.append(["No.", "Customer name", "Company / note", "Street address", "City & state", "ZIP code", "Address check"])
            sheet.append([1, "Sample A", "Example Co", "10 Sample Street", "Example RI", "02852", ""])
            sheet.append([2, "Sample B", "", "20 Sample Street", "Example GA", 30066, ""])
            xlsx = io.BytesIO()
            book.save(xlsx)
            imported = client.post("/label-batches/import", data={"title":"Dispatch"}, files={"workbook":("sample.xlsx",xlsx.getvalue(),"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")}, headers=staff)
            self.assertEqual(imported.status_code, 201)
            imported_header = {"X-Label-Token": imported.json()["token"], "X-Label-User": "Test User"}
            imported_rows = client.get("/public-labels/batch", headers=imported_header).json()["slots"]
            self.assertEqual(len(imported_rows), 2)
            self.assertEqual(imported_rows[0]["zip_code"], "02852")
            self.assertEqual(imported_rows[0]["company"], "Example Co")
            self.assertEqual(client.put("/public-labels/slots/1/pdf", content=pdf, headers={**imported_header,"Content-Type":"application/pdf"}).status_code, 200)
            moved = client.post("/public-labels/move", json={"source":1,"target":3}, headers=imported_header)
            self.assertEqual(moved.status_code, 200)
            self.assertEqual(moved.json()["slots"][0]["name"], "Sample B")
            self.assertEqual(moved.json()["slots"][1]["name"], "Sample A")
            self.assertEqual(moved.json()["slots"][1]["filename"], "03.pdf")
            self.assertEqual(client.get("/public-labels/slots/3/pdf", headers=imported_header).content, pdf)
            self.assertEqual(client.get("/public-labels/slots/1/pdf", headers=imported_header).status_code, 404)
            back = client.post("/public-labels/move", json={"source":3,"target":1}, headers=imported_header)
            self.assertEqual(back.json()["slots"][0]["name"], "Sample A")
            self.assertEqual(client.get("/public-labels/slots/1/pdf", headers=imported_header).content, pdf)
            removed = client.delete("/public-labels/slots/2", headers=imported_header)
            self.assertEqual(removed.status_code, 200)
            self.assertEqual([row["number"] for row in client.get("/public-labels/batch", headers=imported_header).json()["slots"]], [1])


if __name__ == "__main__":
    unittest.main()
