import { test } from "node:test";
import assert from "node:assert/strict";
import { buildServicePaymentLedger } from "../src/utils/servicePaymentLedger.js";

test("ledger reconciles production, shipping, fulfillment and confirmed payments without duplicate charges", () => {
  const order = { id: 1, status: "Confirmed", request_no: "ST-MFG-1", product_name: "Product A", quoted_total: 100, shipping_cost: 20, created_at: "2026-12-01" };
  const rows = buildServicePaymentLedger({
    orders: [order, { id: 2, status: "Cancelled", quoted_total: 300, shipping_cost: 30, created_at: "2026-12-01" }],
    shippingRequests: [
      { id: 1, request_type: "manufacturing", shipping_cost: 20, status: "Shipped", created_at: "2026-12-01" },
      { id: 1, shipping_cost: 25, status: "Shipped", created_at: "2026-12-02", item_description: "Parcel" },
      { id: 8, shipping_cost: 70, status: "Cancelled", created_at: "2026-12-02" },
    ],
    fulfillmentOrders: [{ id: 5, status: "Shipped", total_cost: 10, created_at: "2026-12-03", request_no: "F-5" }],
    payments: [
      { id: 1, order, status: "Confirmed", amount: 60, paid_at: "2026-12-04" },
      { id: 2, order, status: "Pending confirmation", amount: 15, paid_at: "2026-12-05" },
      { id: 3, order, status: "Rejected", amount: 5, paid_at: "2026-12-06" },
    ],
  });
  assert.equal(rows.length, 7);
  assert.equal(rows[0].balance, 95);
  assert.equal(rows[1].balance, 95);
  assert.equal(rows[2].balance, 95);
  assert.equal(rows.filter(row => row.category === "Shipping").length, 2);
  assert.equal(rows.find(row => row.ledgerId === "parcel-shipping-1").order.product_name, "Parcel");
  assert.equal(rows.find(row => row.ledgerId === "payment-2").countsTowardBalance, false);
});

test("same-time charge before payment and advance credit uses exact cents", () => {
  const order = { id: 1, quoted_total: 0.1, status: "Quoted", created_at: "2026-12-01" };
  const rows = buildServicePaymentLedger({ orders: [order], payments: [{ id: 1, order, status: "Confirmed", amount: 0.3, paid_at: "2026-12-01" }] });
  assert.equal(rows[0].balance, -0.2);
  assert.equal(rows[1].balance, 0.1);
});
