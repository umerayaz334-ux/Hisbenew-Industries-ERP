import { useEffect, useRef, useState } from "react";
import api from "../api/api";
import "./AdminLocalCreateDialog.css";

const eligible = (client) => client.is_active !== false && client.manufacturing_enabled !== false;
const errorText = (error) => {
  const detail = error?.response?.data?.detail;
  return Array.isArray(detail) ? detail.map((item) => item.msg).join("; ")
    : typeof detail === "string" ? detail : "Could not create the record. Please try again.";
};

export default function AdminLocalCreateDialog({ kind, clients, products = [], initialClientId, onClose, onCreated }) {
  const isOrder = kind === "order";
  const accounts = clients.filter(eligible);
  const [clientId, setClientId] = useState(() => accounts.some((client) => String(client.id) === String(initialClientId)) ? String(initialClientId) : "");
  const [catalogId, setCatalogId] = useState("");
  const [includeShipping, setIncludeShipping] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const dialog = useRef(null);
  const inFlight = useRef(false);
  const account = accounts.find((client) => String(client.id) === clientId);
  const catalog = products.filter((product) => String(product.service_taker_id) === clientId && product.is_active !== false);

  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => { if (element.open) element.close(); };
  }, []);

  const submit = async (event) => {
    event.preventDefault();
    if (inFlight.current || !account) return;
    const form = new FormData(event.currentTarget);
    const value = (name) => String(form.get(name) || "").trim();
    const numeric = (name) => value(name) === "" ? null : Number(value(name));
    const payload = { service_taker_id: Number(clientId), quantity: Number(value("quantity")), notes: value("notes") || null };
    if (isOrder) {
      Object.assign(payload, {
        product_id: catalogId ? Number(catalogId) : null,
        product_name: catalogId ? null : value("product_name"),
        client_reference: value("client_reference") || null,
        shipping_requested: includeShipping,
        shipping_recipient_name: includeShipping ? value("recipient_name") : null,
        shipping_address: includeShipping ? value("shipping_address") : null,
      });
    } else {
      Object.assign(payload, {
        recipient_name: value("recipient_name"), shipping_address: value("shipping_address"),
        item_description: value("item_description"), status: value("status"),
        courier: value("courier") || null, tracking_number: value("tracking_number") || null,
        shipping_weight_kg: numeric("shipping_weight_kg"), shipping_cost: numeric("shipping_cost") ?? 0,
      });
    }
    if ((isOrder && !catalogId && !payload.product_name) ||
        ((!isOrder || includeShipping) && (!value("recipient_name") || !value("shipping_address"))) ||
        (!isOrder && !payload.item_description)) {
      setError("Please complete the required fields."); return;
    }
    inFlight.current = true;
    setSaving(true);
    setError("");
    let created;
    try {
      const { data } = await api.post(isOrder ? "/service-takers/admin/local-orders" : "/service-takers/admin/shipping-requests", payload);
      created = data;
    } catch (submitError) {
      setError(errorText(submitError));
      inFlight.current = false;
      setSaving(false);
      return;
    }
    // The record has been saved. Close before refreshing so it cannot be submitted twice.
    onCreated(created);
  };

  const shippingFields = (
    <>
      <label>Recipient name<input name="recipient_name" required maxLength={200} placeholder="Full name" /></label>
      <label className="alc-wide">Shipping address<textarea name="shipping_address" required maxLength={2000} rows={2} placeholder="Full delivery address" /></label>
    </>
  );

  return (
    <dialog ref={dialog} className="alc-dialog" aria-labelledby="alc-title" onCancel={(event) => { event.preventDefault(); if (!inFlight.current) onClose(); }}>
      <form onSubmit={submit}>
        <header className="alc-header">
          <div><h2 id="alc-title">{isOrder ? "Add local order" : "Add shipment"}</h2><p>Create on behalf of a service taker.</p></div>
          <button type="button" className="alc-close" aria-label="Close" disabled={saving} onClick={onClose}>×</button>
        </header>
        <div className="alc-body">
          <fieldset disabled={saving}>
            <label className="alc-wide">Service taker account
              <select required value={clientId} onChange={(event) => { setClientId(event.target.value); setCatalogId(""); }}>
                <option value="">Select service taker</option>
                {accounts.map((client) => <option key={client.id} value={client.id}>{client.company_name || client.name}{client.username ? " · " + client.username : ""}</option>)}
              </select>
            </label>
            {account ? <p className="alc-account alc-wide">This record will appear in <strong>{account.company_name || account.name}</strong>'s account.</p>
              : !accounts.length ? <p className="alc-account alc-wide">No active accounts with local services enabled.</p> : null}
            {isOrder ? <>
              <label className="alc-wide">Product
                <select value={catalogId} onChange={(event) => setCatalogId(event.target.value)} disabled={!account}>
                  <option value="">New / custom product</option>
                  {catalog.map((product) => <option key={product.id} value={product.id}>{product.name}{product.sku ? " · " + product.sku : ""}</option>)}
                </select>
              </label>
              {!catalogId && <label className="alc-wide">Product / design name<input required name="product_name" maxLength={240} placeholder="Enter product name" /></label>}
              <label>Client reference<input name="client_reference" maxLength={160} placeholder="Optional" /></label>
              <label>Quantity<input required name="quantity" type="number" min="1" max="100000" step="1" defaultValue="1" /></label>
              <label className="alc-check alc-wide"><input type="checkbox" checked={includeShipping} onChange={(event) => setIncludeShipping(event.target.checked)} /> Include local shipping for this order</label>
              {includeShipping && shippingFields}
            </> : <>
              {shippingFields}
              <label className="alc-wide">Parcel / item description<input required name="item_description" maxLength={2000} placeholder="What is being shipped?" /></label>
              <label>Quantity<input required name="quantity" type="number" min="1" max="100000" step="1" defaultValue="1" /></label>
              <label>Status<select name="status" defaultValue="Submitted">{["Submitted", "Processing", "Shipped", "Delivered"].map((status) => <option key={status}>{status}</option>)}</select></label>
              <label>Courier<input name="courier" maxLength={160} placeholder="Optional" /></label>
              <label>Tracking number<input name="tracking_number" maxLength={200} placeholder="Optional" /></label>
              <label>Weight (kg)<input name="shipping_weight_kg" type="number" min="0" step="any" placeholder="Optional" /></label>
              <label>Shipping cost ({account?.currency || "account currency"})<input name="shipping_cost" type="number" min="0" step="0.01" placeholder="0.00" /></label>
            </>}
            <label className="alc-wide">Notes<textarea name="notes" maxLength={isOrder ? 6000 : 4000} rows={2} placeholder="Optional instructions" /></label>
          </fieldset>
          {error && <div role="alert" className="alc-error">{error}</div>}
        </div>
        <footer className="alc-footer">
          <button className="alc-secondary" type="button" onClick={onClose} disabled={saving}>Cancel</button>
          <button className="alc-primary" type="submit" disabled={saving || !account}>{saving ? "Creating…" : isOrder ? "Create order" : "Create shipment"}</button>
        </footer>
      </form>
    </dialog>
  );
}
