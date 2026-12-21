import io
import unittest
from pydantic import ValidationError
from app.security import verify_pin
from types import SimpleNamespace
from unittest.mock import patch

from fastapi import HTTPException, UploadFile
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.database import Base
from app.models import User
from app.service_takers.models import (
    ServiceTaker,
    ServiceTakerInventoryTransaction,
    ServiceTakerManufacturingOrder,
    ServiceTakerProduct,
    ServiceTakerManufacturingPayment,
    ServiceTakerManufacturingUpdate,
)
from app.service_takers.router import (
    portal_update_profile,
    portal_change_pin,
    admin_delete_local_order,
    admin_delete_shipping_request,
    admin_delete_manufacturing_shipping,
    admin_confirm_manufacturing_payment,
    admin_update_manufacturing_shipping,
    admin_update_manufacturing_request,
    admin_dashboard,
    create_client,
    portal_create_inbound,
    portal_create_order,
    portal_create_product,
    portal_cancel_order,
    portal_dashboard,
    portal_create_general_payment,
    portal_create_manufacturing_payment_request,
    portal_create_manufacturing_request,
    portal_create_shipping_request,
    admin_create_shipping_request,
    admin_create_local_order_request,
    admin_update_shipping_request,
    portal_upload_product_image,
    portal_upload_label,
    receive_inbound,
    ship_order,
    update_order,
)
from app.service_takers.schemas import (
    ServiceTakerProfileUpdate,
    ServiceTakerPinChange,
    ServiceTakerManufacturingAdminUpdate,
    ServiceTakerManufacturingRequestCreate,
    ServiceTakerManufacturingShippingAdminUpdate,
    ServiceTakerCreate,
    ServiceTakerInboundCreate,
    ServiceTakerInboundReceive,
    ServiceTakerOrderAdminUpdate,
    ServiceTakerOrderCreate,
    ServiceTakerProductCreate,
    ServiceTakerShippingRequestCreate,
    ServiceTakerShippingRequestAdminCreate,
    ServiceTakerShippingRequestAdminUpdate,
)


class ServiceTakerTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(self.engine)
        self.session_factory = sessionmaker(bind=self.engine)
        self.db = self.session_factory()
        admin = User(
            name="Administrator",
            username="admin",
            pin="test",
            role="admin",
            allowed_pages="[]",
            is_active=True,
        )
        self.db.add(admin)
        self.db.commit()
        self.admin_id = admin.id

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    @staticmethod
    def request(user_id):
        return SimpleNamespace(state=SimpleNamespace(user_id=user_id))

    def create_service_taker(self, username="fulfillment-client"):
        return create_client(
            ServiceTakerCreate(
                company_name="Northstar Goods",
                contact_name="Amina Shah",
                username=username,
                pin="2468",
                currency="USD",
                pick_pack_fee=2,
                additional_item_fee=0.5,
                label_fee=1,
            ),
            self.request(self.admin_id),
            self.db,
        )

    def test_portal_profile_and_pin_changes_are_scoped_and_validated(self):
        client = self.create_service_taker("profile-client")
        other = self.create_service_taker("other-profile-client")
        request = self.request(client["user_id"])
        result = portal_update_profile(ServiceTakerProfileUpdate(
            contact_name=" Updated Name ", email=" new@example.com ", phone="03001234567",
            billing_address="42 Example Street"), request, self.db)
        self.assertEqual(result["email"], "new@example.com")
        self.assertEqual(result["contact_name"], "Updated Name")
        self.assertEqual(portal_dashboard(request, self.db)["client"]["email"], "new@example.com")
        user = self.db.get(User, client["user_id"])
        self.assertEqual(user.email, "new@example.com")
        self.assertNotEqual(self.db.get(User, other["user_id"]).email, "new@example.com")
        with self.assertRaises(ValidationError):
            ServiceTakerProfileUpdate(contact_name="Name", email="invalid")
        with self.assertRaises(ValidationError):
            ServiceTakerProfileUpdate(contact_name="Name", is_active=False)
        with self.assertRaises(ValidationError):
            ServiceTakerProfileUpdate(contact_name="   ")
        with self.assertRaises(HTTPException):
            portal_update_profile(ServiceTakerProfileUpdate(contact_name="Admin"), self.request(self.admin_id), self.db)
        original_hash = user.pin
        for current, new, confirm in [("9999", "1357", "1357"), ("2468", "1357", "0000"), ("2468", "2468", "2468")]:
            with self.assertRaises(HTTPException):
                portal_change_pin(ServiceTakerPinChange(current_pin=current, new_pin=new, confirm_pin=confirm), request, self.db)
            self.assertEqual(user.pin, original_hash)
        with self.assertRaises(ValidationError):
            ServiceTakerPinChange(current_pin="2468", new_pin="abc1", confirm_pin="abc1")
        portal_change_pin(ServiceTakerPinChange(current_pin="2468", new_pin="1357", confirm_pin="1357"), request, self.db)
        self.assertTrue(verify_pin("1357", user.pin))
        self.assertFalse(verify_pin("2468", user.pin))
        self.assertIsNone(user.raw_pin)
        self.assertTrue(verify_pin("2468", self.db.get(User, other["user_id"]).pin))
        cleared = portal_update_profile(ServiceTakerProfileUpdate(contact_name="Updated Name", email=""), request, self.db)
        self.assertIsNone(cleared["email"])
        self.assertIsNone(user.email)

    def test_admin_can_create_orders_and_parcels_for_selected_service_taker(self):
        client = self.create_service_taker("admin-entry-client")
        other = self.create_service_taker("admin-entry-other")
        admin_request = self.request(self.admin_id)
        order_payload = ServiceTakerManufacturingRequestCreate(
            service_taker_id=client["id"], product_name="Custom product",
            quantity=4, shipping_requested=True,
            shipping_recipient_name="Recipient", shipping_address="42 Example Street",
        )
        shipping_payload = ServiceTakerShippingRequestAdminCreate(
            service_taker_id=client["id"], recipient_name="Recipient",
            shipping_address="42 Example Street", item_description="A separate parcel",
            quantity=2, shipping_cost=1250, courier="TCS", tracking_number="TRACK-TEST",
            shipping_weight_kg=2.5, status="Shipped",
        )
        order = admin_create_local_order_request(order_payload, admin_request, self.db)
        shipping = admin_create_shipping_request(shipping_payload, admin_request, self.db)
        self.assertEqual(order["service_taker_id"], client["id"])
        self.assertEqual(order["status"], "Quote requested")
        self.assertEqual(order["updates"][0]["created_by_user_id"], self.admin_id)
        self.assertEqual(order["updates"][0]["actor_type"], "company")
        self.assertEqual(shipping["service_taker_id"], client["id"])
        self.assertEqual(shipping["shipping_cost"], 1250)
        self.assertEqual(shipping["tracking_number"], "TRACK-TEST")
        self.assertEqual(shipping["status"], "Shipped")
        dashboard = portal_dashboard(self.request(client["user_id"]), self.db)
        self.assertEqual([row["id"] for row in dashboard["manufacturing_orders"]], [order["id"]])
        self.assertEqual(len(dashboard["shipping_requests"]), 2)
        self.assertEqual(dashboard["stats"]["account_balance_due"], 1250)
        other_dashboard = portal_dashboard(self.request(other["user_id"]), self.db)
        self.assertEqual(other_dashboard["manufacturing_orders"], [])
        self.assertEqual(other_dashboard["shipping_requests"], [])
        wrong_tenant_request = SimpleNamespace(state=SimpleNamespace(
            user_id=self.admin_id, tenant_id=999999))
        for create, payload in (
            (admin_create_local_order_request, order_payload),
            (admin_create_shipping_request, shipping_payload),
        ):
            with self.assertRaises(HTTPException) as denied:
                create(payload, self.request(other["user_id"]), self.db)
            self.assertEqual(denied.exception.status_code, 403)
            with self.assertRaises(HTTPException) as wrong_tenant:
                create(payload, wrong_tenant_request, self.db)
            self.assertEqual(wrong_tenant.exception.status_code, 404)

    def test_shipping_service_and_private_notes(self):
        client = self.create_service_taker("private-shipping-client")
        admin = self.request(self.admin_id)
        portal = self.request(client["user_id"])
        parcel = admin_create_shipping_request(
            ServiceTakerShippingRequestAdminCreate(
                service_taker_id=client["id"], recipient_name="Recipient",
                shipping_address="42 Example Street", item_description="Parcel",
                shipping_service="Economy", internal_note="Private parcel note",
                notes="Shared customer note",
            ), admin, self.db,
        )
        order = admin_create_local_order_request(
            ServiceTakerManufacturingRequestCreate(
                service_taker_id=client["id"], product_name="Made to order",
                quantity=1, shipping_requested=True, shipping_recipient_name="Recipient",
                shipping_address="42 Example Street",
            ), admin, self.db,
        )
        self.assertEqual(parcel["internal_note"], "Private parcel note")
        update = admin_update_shipping_request(
            parcel["id"], ServiceTakerShippingRequestAdminUpdate(shipping_service="Express", internal_note="Updated private parcel note"),
            admin, self.db,
        )
        self.assertEqual(update["shipping_service"], "Express")
        made = admin_update_manufacturing_shipping(
            order["id"], ServiceTakerManufacturingShippingAdminUpdate(shipping_service="Economy", internal_note="Private manufacturing note"),
            admin, self.db,
        )
        self.assertEqual(made["internal_note"], "Private manufacturing note")
        admin_rows = admin_dashboard(admin, self.db)["shipping_requests"]
        self.assertEqual({row["internal_note"] for row in admin_rows}, {"Updated private parcel note", "Private manufacturing note"})
        portal_data = portal_dashboard(portal, self.db)
        self.assertEqual({row["shipping_service"] for row in portal_data["shipping_requests"]}, {"Express", "Economy"})
        self.assertTrue(all("internal_note" not in row for row in portal_data["shipping_requests"]))
        self.assertNotIn("Private manufacturing note", str(portal_data))
        self.assertNotIn("Updated private parcel note", str(portal_data))
        self.assertIn("Shared customer note", str(portal_data))
        for fn, row, payload in (
            (admin_update_shipping_request, parcel, ServiceTakerShippingRequestAdminUpdate(internal_note="Forbidden")),
            (admin_update_manufacturing_shipping, order, ServiceTakerManufacturingShippingAdminUpdate(internal_note="Forbidden")),
        ):
            with self.assertRaises(HTTPException) as denied:
                fn(row["id"], payload, portal, self.db)
            self.assertEqual(denied.exception.status_code, 403)
            wrong_tenant = SimpleNamespace(state=SimpleNamespace(user_id=self.admin_id, tenant_id=999999))
            with self.assertRaises(HTTPException) as denied:
                fn(row["id"], payload, wrong_tenant, self.db)
            self.assertEqual(denied.exception.status_code, 404)
        admin_update_shipping_request(parcel["id"], ServiceTakerShippingRequestAdminUpdate(internal_note=None), admin, self.db)
        admin_rows = admin_dashboard(admin, self.db)["shipping_requests"]
        self.assertIsNone(next(row for row in admin_rows if row.get("request_type") != "manufacturing")["internal_note"])

    def test_independent_shipping_request_and_admin_quote(self):
        client = self.create_service_taker("parcel-client")
        created = portal_create_shipping_request(
            ServiceTakerShippingRequestCreate(
                recipient_name="Parcel recipient",
                shipping_address="42 Example Street",
                item_description="Two cartons of customer-owned goods",
                quantity=2,
                notes="Please call before delivery.",
            ),
            self.request(client["user_id"]),
            self.db,
        )
        self.assertEqual(created["item_description"], "Two cartons of customer-owned goods")
        self.assertEqual(created["quantity"], 2)
        updated = admin_update_shipping_request(
            created["id"],
            ServiceTakerShippingRequestAdminUpdate(
                status="Shipped",
                shipping_weight_kg=3.5,
                shipping_cost=1250,
                courier="TCS",
                tracking_number="TRACK-123",
            ),
            self.request(self.admin_id),
            self.db,
        )
        self.assertEqual(updated["tracking_number"], "TRACK-123")
        self.assertEqual(updated["shipping_cost"], 1250)
        dashboard = portal_dashboard(self.request(client["user_id"]), self.db)
        self.assertEqual(len(dashboard["shipping_requests"]), 1)
        self.assertEqual(dashboard["stats"]["account_balance_due"], 1250)
        admin_update_shipping_request(
            created["id"], ServiceTakerShippingRequestAdminUpdate(status="Delivered"),
            self.request(self.admin_id), self.db,
        )
        delivered = portal_dashboard(self.request(client["user_id"]), self.db)
        self.assertEqual(delivered["shipping_requests"][0]["status"], "Delivered")
        self.assertEqual(delivered["shipping_requests"][0]["tracking_number"], "TRACK-123")
        self.assertEqual(delivered["stats"]["account_balance_due"], 1250)

    def test_bulk_delete_reverses_charges_and_payments(self):
        client = self.create_service_taker("bulk-client")
        admin_request = self.request(self.admin_id)
        client_request = self.request(client["user_id"])
        parcel = portal_create_shipping_request(
            ServiceTakerShippingRequestCreate(recipient_name="Recipient", shipping_address="Address", item_description="Parcel"),
            client_request, self.db,
        )
        with self.assertRaises(HTTPException) as denied:
            admin_delete_shipping_request(parcel["id"], client_request, self.db)
        self.assertEqual(denied.exception.status_code, 403)
        admin_update_shipping_request(parcel["id"], ServiceTakerShippingRequestAdminUpdate(shipping_cost=50, status="Delivered"), admin_request, self.db)
        self.assertEqual(portal_dashboard(client_request, self.db)["stats"]["account_balance_due"], 50)
        admin_delete_shipping_request(parcel["id"], admin_request, self.db)
        self.assertEqual(portal_dashboard(client_request, self.db)["shipping_requests"], [])
        self.assertEqual(portal_dashboard(client_request, self.db)["stats"]["account_balance_due"], 0)

        order = portal_create_manufacturing_request(
            ServiceTakerManufacturingRequestCreate(product_name="Bulk test", quantity=1, shipping_requested=True,
                                                  shipping_recipient_name="Recipient", shipping_address="Address"),
            client_request, self.db,
        )
        admin_update_manufacturing_shipping(order["id"], ServiceTakerManufacturingShippingAdminUpdate(status="Delivered", shipping_cost=75), admin_request, self.db)
        admin_delete_manufacturing_shipping(order["id"], admin_request, self.db)
        dashboard = portal_dashboard(client_request, self.db)
        self.assertEqual(dashboard["shipping_requests"], [])
        self.assertTrue(any(row["id"] == order["id"] for row in dashboard["manufacturing_orders"]))
        self.assertEqual(dashboard["stats"]["account_balance_due"], 0)
        admin_update_manufacturing_request(order["id"], ServiceTakerManufacturingAdminUpdate(quoted_unit_price=100, status="Completed", shipping_cost=25), admin_request, self.db)
        payment = portal_create_general_payment(client_request, amount=50, payment_type="Payment", note="Deletion test", manufacturing_order_id=order["id"], proof_file=None, db=self.db)
        admin_confirm_manufacturing_payment(order["id"], payment["id"], admin_request, self.db)
        self.assertEqual(portal_dashboard(client_request, self.db)["stats"]["account_balance_due"], 75)
        with self.assertRaises(HTTPException) as denied:
            admin_delete_local_order(order["id"], client_request, self.db)
        self.assertEqual(denied.exception.status_code, 403)
        admin_delete_local_order(order["id"], admin_request, self.db)
        self.assertFalse(any(row["id"] == order["id"] for row in portal_dashboard(client_request, self.db)["manufacturing_orders"]))
        self.assertEqual(portal_dashboard(client_request, self.db)["stats"]["account_balance_due"], 0)
        self.assertEqual(portal_dashboard(client_request, self.db)["stats"]["advance_credit"], 0)
        self.assertEqual(self.db.query(ServiceTakerManufacturingPayment).filter_by(manufacturing_order_id=order["id"]).count(), 0)
        self.assertEqual(self.db.query(ServiceTakerManufacturingUpdate).filter_by(manufacturing_order_id=order["id"]).count(), 0)

    def test_client_stock_is_received_reserved_and_shipped_separately(self):
        client_record = self.create_service_taker()
        service_taker_id = client_record["id"]
        user_id = client_record["user_id"]

        product_record = portal_create_product(
            ServiceTakerProductCreate(
                sku="CLIENT-SKU-1",
                name="Client-owned product",
                unit_weight_kg=1.25,
                length_cm=24,
                width_cm=18,
                height_cm=9,
            ),
            self.request(user_id),
            self.db,
        )
        product_id = product_record["id"]
        self.assertEqual(product_record["unit_weight_kg"], 1.25)
        self.assertEqual(product_record["length_cm"], 24)
        self.assertEqual(product_record["width_cm"], 18)
        self.assertEqual(product_record["height_cm"], 9)
        self.assertEqual(product_record["stock_status"], "Out of stock")
        self.assertNotIn("reorder_level", product_record)
        self.assertNotIn("is_low_stock", product_record)

        image = UploadFile(filename="product.webp", file=io.BytesIO(b"image"))
        with patch(
            "app.service_takers.router.save_product_image",
            return_value="/static/uploads/service-product-test.webp",
        ):
            product_with_image = portal_upload_product_image(
                product_id,
                self.request(user_id),
                image,
                self.db,
            )
        self.assertEqual(
            product_with_image["image_url"],
            "/static/uploads/service-product-test.webp",
        )

        inbound_record = portal_create_inbound(
            ServiceTakerInboundCreate(
                client_reference="PO-100",
                carrier="UPS",
                tracking_number="1ZTEST",
                items=[{"product_id": product_id, "quantity": 10}],
            ),
            self.request(user_id),
            self.db,
        )
        received_record = receive_inbound(
            inbound_record["id"],
            ServiceTakerInboundReceive(items=[]),
            self.request(self.admin_id),
            self.db,
        )
        self.assertEqual(received_record["received_quantity"], 10)

        order_record = portal_create_order(
            ServiceTakerOrderCreate(
                client_reference="ORDER-22",
                recipient_name="Customer One",
                address_line_1="10 Main Street",
                city="Austin",
                state="TX",
                postal_code="78701",
                country="USA",
                label_source="Client",
                items=[{"product_id": product_id, "quantity": 3}],
            ),
            self.request(user_id),
            self.db,
        )
        self.assertEqual(order_record["status"], "Awaiting label")
        self.assertEqual(order_record["pick_pack_cost"], 3)

        dashboard = portal_dashboard(self.request(user_id), self.db)
        self.assertEqual(dashboard["stats"]["quantity_on_hand"], 10)
        self.assertEqual(dashboard["stats"]["reserved_quantity"], 3)
        self.assertEqual(dashboard["stats"]["available_quantity"], 7)
        self.assertEqual(dashboard["products"][0]["stock_status"], "In stock")

        label = UploadFile(filename="label.pdf", file=io.BytesIO(b"%PDF-test"))
        with patch(
            "app.service_takers.router.save_label_file",
            return_value=("/static/uploads/test-label.pdf", "label.pdf"),
        ):
            labeled_order = portal_upload_label(
                order_record["id"],
                self.request(user_id),
                label,
                self.db,
            )
        self.assertEqual(labeled_order["status"], "Submitted")

        cost_record = update_order(
            order_record["id"],
            ServiceTakerOrderAdminUpdate(
                status="Ready",
                courier="UPS",
                tracking_number="TRACK-22",
                shipping_cost=5,
                pick_pack_cost=3,
                label_cost=0,
                other_cost=0,
            ),
            self.request(self.admin_id),
            self.db,
        )
        self.assertEqual(cost_record["total_cost"], 8)

        dashboard_with_charge = portal_dashboard(self.request(user_id), self.db)
        self.assertEqual(dashboard_with_charge["stats"]["fulfillment_balance_due"], 8)
        self.assertEqual(dashboard_with_charge["stats"]["account_balance_due"], 8)

        shipped_record = ship_order(
            order_record["id"],
            self.request(self.admin_id),
            self.db,
        )
        self.assertEqual(shipped_record["status"], "Shipped")

        product = self.db.query(ServiceTakerProduct).filter(
            ServiceTakerProduct.id == product_id
        ).one()
        self.assertEqual(product.service_taker_id, service_taker_id)
        self.assertEqual(product.quantity_on_hand, 7)
        self.assertEqual(product.reserved_quantity, 0)
        movements = (
            self.db.query(ServiceTakerInventoryTransaction)
            .filter(
                ServiceTakerInventoryTransaction.service_taker_id
                == service_taker_id
            )
            .order_by(ServiceTakerInventoryTransaction.id)
            .all()
        )
        self.assertEqual([movement.quantity_change for movement in movements], [10, -3])

    def test_portal_cannot_access_admin_dashboard_or_another_client(self):
        first = self.create_service_taker("first-client")
        second = self.create_service_taker("second-client")

        with self.assertRaises(HTTPException) as forbidden:
            admin_dashboard(self.request(first["user_id"]), self.db)
        self.assertEqual(forbidden.exception.status_code, 403)

        first_dashboard = portal_dashboard(
            self.request(first["user_id"]),
            self.db,
        )
        self.assertEqual(first_dashboard["client"]["id"], first["id"])
        self.assertNotEqual(first_dashboard["client"]["id"], second["id"])
        self.assertEqual(len(first_dashboard["clients"]), 1)
        self.assertEqual(self.db.query(ServiceTaker).count(), 2)

    def test_portal_dashboard_batches_manufacturing_history_queries(self):
        client = self.create_service_taker()

        def load_dashboard(order_numbers):
            self.db.add_all(
                ServiceTakerManufacturingOrder(
                    service_taker_id=client["id"],
                    request_no=f"TEST-{index}",
                    product_name="Test product",
                )
                for index in order_numbers
            )
            self.db.commit()
            queries = []

            def count_query(conn, cursor, statement, parameters, context, executemany):
                queries.append(statement)

            event.listen(self.engine, "before_cursor_execute", count_query)
            try:
                with self.session_factory() as session:
                    dashboard = portal_dashboard(self.request(client["user_id"]), session)
            finally:
                event.remove(self.engine, "before_cursor_execute", count_query)
            return dashboard, len(queries)

        first, first_queries = load_dashboard(range(1))
        many, many_queries = load_dashboard(range(1, 20))

        self.assertEqual(len(first["manufacturing_orders"]), 1)
        self.assertEqual(len(many["manufacturing_orders"]), 20)
        self.assertEqual(many["client"], many["clients"][0])
        self.assertEqual(many_queries, first_queries)

    def test_cancelled_orders_release_stock_and_have_no_charges(self):
        client_record = self.create_service_taker()
        user_id = client_record["user_id"]
        product_record = portal_create_product(
            ServiceTakerProductCreate(
                sku="CANCEL-SKU",
                name="Cancellation test product",
            ),
            self.request(user_id),
            self.db,
        )
        product = self.db.query(ServiceTakerProduct).filter(
            ServiceTakerProduct.id == product_record["id"]
        ).one()
        product.quantity_on_hand = 5
        self.db.commit()

        portal_order = portal_create_order(
            ServiceTakerOrderCreate(
                recipient_name="Cancelled Customer",
                address_line_1="12 Test Street",
                city="Austin",
                state="TX",
                postal_code="78701",
                country="USA",
                label_source="Hisbenew",
                items=[{"product_id": product.id, "quantity": 1}],
            ),
            self.request(user_id),
            self.db,
        )
        self.assertGreater(portal_order["total_cost"], 0)
        cancelled = portal_cancel_order(
            portal_order["id"],
            self.request(user_id),
            self.db,
        )
        self.assertEqual(cancelled["status"], "Cancelled")
        for field in (
            "shipping_cost",
            "pick_pack_cost",
            "label_cost",
            "other_cost",
            "total_cost",
        ):
            self.assertEqual(cancelled[field], 0)
        self.db.refresh(product)
        self.assertEqual(product.reserved_quantity, 0)

        admin_order = portal_create_order(
            ServiceTakerOrderCreate(
                recipient_name="Admin Cancelled Customer",
                address_line_1="14 Test Street",
                city="Austin",
                state="TX",
                postal_code="78701",
                country="USA",
                label_source="Hisbenew",
                items=[{"product_id": product.id, "quantity": 1}],
            ),
            self.request(user_id),
            self.db,
        )
        admin_cancelled = update_order(
            admin_order["id"],
            ServiceTakerOrderAdminUpdate(
                status="Cancelled",
                shipping_cost=12,
                pick_pack_cost=4,
                label_cost=2,
                other_cost=3,
            ),
            self.request(self.admin_id),
            self.db,
        )
        self.assertEqual(admin_cancelled["total_cost"], 0)
        self.assertEqual(admin_cancelled["shipping_cost"], 0)
        self.assertEqual(admin_cancelled["pick_pack_cost"], 0)
        self.assertEqual(admin_cancelled["label_cost"], 0)
        self.assertEqual(admin_cancelled["other_cost"], 0)

    def test_manufacturing_only_order_quote_cost_tracking_and_payment_review(self):
        client = create_client(
            ServiceTakerCreate(
                company_name="Manufacturing Client",
                contact_name="Amina Shah",
                username="manufacturing-client",
                pin="2468",
                currency="PKR",
                fulfillment_enabled=False,
                manufacturing_enabled=True,
            ),
            self.request(self.admin_id),
            self.db,
        )
        user_id = client["user_id"]
        order = portal_create_manufacturing_request(
            ServiceTakerManufacturingRequestCreate(
                product_name="Custom product",
                quantity=5,
                notes="Use the attached reference design.",
            ),
            self.request(user_id),
            self.db,
        )
        self.assertEqual(order["status"], "Quote requested")
        self.assertEqual(order["quantity"], 5)

        quoted = admin_update_manufacturing_request(
            order["id"],
            ServiceTakerManufacturingAdminUpdate(
                status="Completed",
                quoted_unit_price=10,
                other_cost=5,
                other_cost_label="Packing",
                courier="TCS",
                tracking_number="PK-TRACK-123",
            ),
            self.request(self.admin_id),
            self.db,
        )
        self.assertEqual(quoted["quoted_total"], 55)
        self.assertEqual(quoted["other_cost"], 5)
        self.assertEqual(quoted["other_cost_label"], "Packing")
        self.assertEqual(quoted["courier"], "TCS")
        self.assertEqual(quoted["tracking_number"], "PK-TRACK-123")
        reloaded = next(
            row for row in admin_dashboard(self.request(self.admin_id), self.db)["manufacturing_orders"]
            if row["id"] == order["id"]
        )
        self.assertEqual(reloaded["other_cost"], 5)
        self.assertEqual(reloaded["other_cost_label"], "Packing")
        client_order = next(
            row for row in portal_dashboard(self.request(user_id), self.db)["manufacturing_orders"]
            if row["id"] == order["id"]
        )
        self.assertEqual(client_order["other_cost"], 5)
        self.assertEqual(client_order["other_cost_label"], "Packing")

        payment_order = portal_create_manufacturing_payment_request(
            order["id"],
            self.request(user_id),
            amount=25,
            payment_type="Deposit",
            note="Bank transfer sent",
            proof_file=None,
            db=self.db,
        )
        payment = payment_order["payments"][0]
        self.assertEqual(payment["status"], "Pending confirmation")
        self.assertEqual(payment["amount"], 25)
        confirmed = admin_confirm_manufacturing_payment(
            order["id"], payment["id"], self.request(self.admin_id), self.db
        )
        self.assertEqual(confirmed["paid_total"], 25)
        self.assertEqual(confirmed["payments"][0]["status"], "Confirmed")

    def test_quote_quantity_updates_totals_and_client_view(self):
        client = self.create_service_taker()
        admin_request = self.request(self.admin_id)
        client_request = self.request(client["user_id"])
        order = portal_create_manufacturing_request(
            ServiceTakerManufacturingRequestCreate(product_name="Custom product", quantity=5),
            client_request, self.db,
        )
        admin_update_manufacturing_request(
            order["id"], ServiceTakerManufacturingAdminUpdate(
                quoted_unit_price=10, other_cost=5, deposit_required=20,
            ), admin_request, self.db,
        )
        updated = admin_update_manufacturing_request(
            order["id"], ServiceTakerManufacturingAdminUpdate(quantity=8), admin_request, self.db,
        )
        self.assertEqual(updated["quantity"], 8)
        self.assertEqual(updated["quoted_total"], 85)
        self.assertEqual(updated["balance_due"], 85)
        self.assertEqual(updated["deposit_required"], 20)
        visible = next(row for row in portal_dashboard(client_request, self.db)["manufacturing_orders"] if row["id"] == order["id"])
        self.assertEqual(visible["quantity"], 8)
        self.assertEqual(visible["quoted_total"], 85)
        self.assertTrue(self.db.query(ServiceTakerManufacturingUpdate).filter_by(
            manufacturing_order_id=order["id"], message="Quantity changed from 5 to 8 units."
        ).first())
        unchanged = admin_update_manufacturing_request(
            order["id"], ServiceTakerManufacturingAdminUpdate(admin_notes="Keep quantity"), admin_request, self.db,
        )
        self.assertEqual(unchanged["quantity"], 8)
        admin_update_manufacturing_request(
            order["id"], ServiceTakerManufacturingAdminUpdate(status="Completed"), admin_request, self.db,
        )
        with self.assertRaises(HTTPException) as error:
            admin_update_manufacturing_request(
                order["id"], ServiceTakerManufacturingAdminUpdate(quantity=9), admin_request, self.db,
            )
        self.assertEqual(error.exception.status_code, 409)

    def test_quote_quantity_validation(self):
        for quantity in (0, -1, 1.5, 100001, None):
            with self.subTest(quantity=quantity), self.assertRaises(ValidationError):
                ServiceTakerManufacturingAdminUpdate(quantity=quantity)

    def test_shipping_requested_with_manufacturing_order_appears_in_local_and_client_shipping(self):
        client = create_client(
            ServiceTakerCreate(
                company_name="Manufacturing Client",
                contact_name="Amina Shah",
                username="manufacturing-shipping-client",
                pin="2468",
                currency="PKR",
                fulfillment_enabled=False,
                manufacturing_enabled=True,
            ),
            self.request(self.admin_id),
            self.db,
        )
        order = portal_create_manufacturing_request(
            ServiceTakerManufacturingRequestCreate(
                product_name="Custom parcel item",
                quantity=2,
                shipping_requested=True,
                shipping_recipient_name="Parcel recipient",
                shipping_address="42 Example Street",
            ),
            self.request(client["user_id"]),
            self.db,
        )

        admin_shipping = admin_dashboard(self.request(self.admin_id), self.db)["shipping_requests"]
        admin_request = next(row for row in admin_shipping if row["id"] == order["id"] and row["request_type"] == "manufacturing")
        self.assertEqual(admin_request["item_description"], "Custom parcel item")
        self.assertEqual(admin_request["shipping_address"], "42 Example Street")

        updated = admin_update_manufacturing_shipping(
            order["id"],
            ServiceTakerManufacturingShippingAdminUpdate(
                status="Shipped",
                shipping_weight_kg=2.5,
                shipping_cost=850,
                courier="TCS",
                tracking_number="PK-12345",
            ),
            self.request(self.admin_id),
            self.db,
        )
        self.assertEqual(updated["status"], "Shipped")
        self.assertEqual(updated["manufacturing_status"], "Quote requested")

        client_shipping = portal_dashboard(self.request(client["user_id"]), self.db)["shipping_requests"]
        client_request = next(row for row in client_shipping if row["id"] == order["id"] and row["request_type"] == "manufacturing")
        self.assertEqual(client_request["status"], "Shipped")
        self.assertEqual(client_request["shipping_cost"], 850)
        self.assertEqual(client_request["tracking_number"], "PK-12345")
        admin_update_manufacturing_shipping(
            order["id"], ServiceTakerManufacturingShippingAdminUpdate(status="Delivered"),
            self.request(self.admin_id), self.db,
        )
        for dashboard in (admin_dashboard(self.request(self.admin_id), self.db),
                          portal_dashboard(self.request(client["user_id"]), self.db)):
            delivered = next(row for row in dashboard["shipping_requests"]
                             if row["id"] == order["id"] and row["request_type"] == "manufacturing")
            self.assertEqual(delivered["status"], "Delivered")
            self.assertEqual(delivered["manufacturing_status"], "Quote requested")
            self.assertEqual(delivered["shipping_cost"], 850)

    def test_account_payment_creates_advance_credit_after_confirmed_overpayment(self):
        client = create_client(
            ServiceTakerCreate(
                company_name="Account Payment Client",
                contact_name="Amina Shah",
                username="account-payment-client",
                pin="2468",
                currency="PKR",
                fulfillment_enabled=False,
                manufacturing_enabled=True,
            ),
            self.request(self.admin_id),
            self.db,
        )
        order = portal_create_manufacturing_request(
            ServiceTakerManufacturingRequestCreate(product_name="Test order", quantity=1),
            self.request(client["user_id"]),
            self.db,
        )
        admin_update_manufacturing_request(
            order["id"],
            ServiceTakerManufacturingAdminUpdate(status="Completed", quoted_unit_price=100),
            self.request(self.admin_id),
            self.db,
        )

        payment = portal_create_general_payment(
            self.request(client["user_id"]),
            amount=130,
            payment_type="Deposit",
            note="Customer account transfer",
            manufacturing_order_id=None,
            proof_file=None,
            db=self.db,
        )
        self.assertEqual(payment["payment_type"], "Payment")
        self.assertEqual(payment["status"], "Pending confirmation")

        admin_confirm_manufacturing_payment(
            order["id"], payment["id"], self.request(self.admin_id), self.db
        )
        dashboard = portal_dashboard(self.request(client["user_id"]), self.db)
        self.assertEqual(dashboard["stats"]["account_balance_due"], 0)
        self.assertEqual(dashboard["stats"]["advance_credit"], 30)


if __name__ == "__main__":
    unittest.main()
