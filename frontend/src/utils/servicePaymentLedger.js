// Mirror the account statement's charge rules using the portal's existing data.
// Work in cents to avoid floating-point drift in running balances.
const cents = (value) => Math.round((Number(value || 0) + Number.EPSILON) * 100);
const dateValue = (value) => {
  const time = new Date(value || 0).getTime();
  return Number.isFinite(time) ? time : 0;
};

export function buildServicePaymentLedger({
  orders = [], payments = [], shippingRequests = [], fulfillmentOrders = [], products = [], currency = "PKR", dateMode = "added",
}) {
  const entries = [];
  const orderMap = new Map(orders.map((order) => [String(order.id), order]));
  const productMap = new Map(products.map((product) => [String(product.id), product]));
  const charge = (ledgerId, order, category, amount, orderDate, addedDate) => {
    const amountCents = cents(amount);
    if (!amountCents) return;
    const activityDate = dateMode === "added" ? (addedDate || orderDate) : orderDate;
    entries.push({ ledgerId, order, category, amount: amountCents / 100, activityDate, orderDate, addedDate: addedDate || null, activityType: "charge", countsTowardBalance: true, deltaCents: amountCents });
  };

  for (const order of orders) {
    if (["Cancelled", "Rejected"].includes(order.status)) continue;
    charge(`production-${order.id}`, order, "Production", order.quoted_total ?? (Number(order.quoted_unit_price || 0) * Number(order.quantity || 0) + Number(order.other_cost || 0)), order.confirmed_at || order.created_at, order.charges_added_at || order.updated_at || order.confirmed_at || order.created_at);
    charge(`manufacturing-shipping-${order.id}`, order, "Shipping", order.shipping_cost, order.ready_at || order.confirmed_at || order.created_at, order.shipping_charges_added_at || order.charges_added_at || order.updated_at || order.ready_at || order.created_at);
  }
  for (const shipment of shippingRequests) {
    // A manufacturing shipment is a projection of the same order's shipping
    // charge, not a second charge. Standalone parcels are separate.
    if (shipment.request_type === "manufacturing" || shipment.status === "Cancelled") continue;
    const order = { ...shipment, product_name: shipment.item_description };
    charge(`parcel-shipping-${shipment.id}`, order, "Shipping", shipment.shipping_cost, shipment.created_at, shipment.charges_added_at || shipment.updated_at || shipment.created_at);
  }
  for (const shipment of fulfillmentOrders) {
    if (shipment.status === "Cancelled") continue;
    const linkedOrder = orderMap.get(String(shipment.manufacturing_order_id));
    const items = shipment.items || [];
    const names = [...new Set(items.map((item) => item.product_name).filter(Boolean))];
    const product = items.length === 1 ? productMap.get(String(items[0].product_id)) : null;
    const order = {
      ...linkedOrder,
      request_no: shipment.request_no,
      currency: shipment.currency || currency,
      product_name: linkedOrder?.product_name || shipment.manufacturing_product_name || shipment.product_description || names.join(", ") || "Fulfillment shipment",
      image_url: linkedOrder?.image_url || linkedOrder?.product_image_url || product?.image_url,
    };
    charge(`fulfillment-${shipment.id}`, order, "Fulfillment", shipment.total_cost, shipment.created_at || shipment.submitted_at || shipment.shipped_at, shipment.charges_added_at || shipment.updated_at || shipment.shipped_at || shipment.created_at);
  }
  for (const payment of payments) {
    const status = payment.status || "Confirmed";
    const amountCents = cents(payment.amount);
    const countsTowardBalance = status === "Confirmed";
    entries.push({
      ...payment, ledgerId: `payment-${payment.id}`, status,
      amount: amountCents / 100, activityType: "payment", category: "Payment",
      activityDate: payment.paid_at || payment.created_at, orderDate: payment.paid_at || payment.created_at, countsTowardBalance,
      deltaCents: countsTowardBalance ? -amountCents : 0,
    });
  }
  // Chronological running balance; charges precede payments at the same time.
  entries.sort((left, right) =>
    dateValue(left.activityDate) - dateValue(right.activityDate)
    || Number(left.activityType === "payment") - Number(right.activityType === "payment")
    || left.ledgerId.localeCompare(right.ledgerId, undefined, { numeric: true }),
  );
  let balanceCents = 0;
  return entries.map((entry) => {
    balanceCents += entry.deltaCents;
    return { ...entry, balance: balanceCents / 100 };
  }).reverse();
}
