import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import api, { getStaticUrl } from "../api/api";
import "./LocalShipping.css";
import BulkActions from "../components/BulkActions";
import AdminLocalCreateDialog from "../components/AdminLocalCreateDialog";

const dateTime = (value) => {
  if (!value) return "Date not available";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date not available" : date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
};

const shortDate = (value) => {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
};

const requestKey = (request) => `${request.request_type || "parcel"}-${request.id}`;

const amount = (value, currency = "PKR") => {
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency, maximumFractionDigits: 2 }).format(Number(value || 0));
  } catch {
    return `${currency} ${Number(value || 0).toLocaleString()}`;
  }
};

function ParcelThumbnail({ imageUrl, name }) {
  const [failed, setFailed] = useState(false);
  return <span className="local-shipping-thumbnail">
    {imageUrl && !failed ? <img src={getStaticUrl(imageUrl, { w: 160 })} alt={name || "Manufacturing order"} loading="lazy" onError={() => setFailed(true)} /> : (
      <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m12 3 9 5-9 5-9-5 9-5Z M3 8v9l9 5 9-5V8 M12 13v9 M7.5 5.5l9 5v4" /></svg>
    )}
  </span>;
}

function PackageCopy({ request }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2200);
    return () => clearTimeout(timer);
  }, [copied]);

  const copy = async () => {
    const item = request.item_description?.trim();
    const qty = request.quantity;
    const name = request.recipient_name?.trim();
    const phone = request.recipient_phone?.trim();
    const address = request.shipping_address?.replace(/\r\n/g, "\n").trim();
    const message = [
      "*\u{1F4E6} Package Details*",
      item ? `*Items:* ${item}${qty ? " × " + qty : ""}` : qty && `*Quantity:* ${qty}`,
      name && `*Name:* ${name}`,
      phone && `*Phone:* ${phone}`,
      address && `*Shipping Address:*\n${address}`,
    ].filter(Boolean).join("\n\n") + "\n---------------------------------------------------";
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
    } catch {
      window.prompt("Copy these package details for WhatsApp", message);
    }
  };

  return <button type="button" className="ls-whatsapp" onClick={copy} aria-live="polite"
    title={`Copy package details for ${request.recipient_name || request.request_no}`}>
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {copied ? <path d="m4 12 5 5L20 6" /> : <><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />

        <path d="M9.5 9.5c.3-.6.6-.6.9-.6h.7c.2 0 .5.1.6.4.3.7.8 2 .9 2.1.1.2.1.4 0 .6s-.3.4-.5.6c-.2.2-.4.4-.2.7.4.7 1.2 1.5 2 1.9.3.2.6.1.8-.1.2-.2.6-.7.8-.9.2-.2.4-.2.6-.1.2.1 1.4.7 1.7.8.2.1.4.2.5.3 0 .3 0 1.2-.8 1.8-.8.6-1.6.6-2.2.5-1.5-.2-3.1-1.2-4.4-2.5-1.3-1.3-2.3-2.9-2.5-4.4-.1-.6-.1-1.4.5-2.2z" /></>}
    </svg>
    {copied ? "Copied!" : "Copy for WhatsApp"}
  </button>;
}

export default function LocalShipping() {
  const [requests, setRequests] = useState([]);
  const [clients, setClients] = useState([]);
  const [search, setSearch] = useState("");
  const [clientFilter, setClientFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selectedRequests, setSelectedRequests] = useState([]);
  const [showCreate, setShowCreate] = useState(false);
  const [expandedRequests, setExpandedRequests] = useState(() => new Set());

  const toggleRequest = (key) => setExpandedRequests((current) => {
    const next = new Set(current);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    return next;
  });

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const { data } = await api.get("/service-takers/admin/dashboard");
      const orders = new Map((Array.isArray(data?.manufacturing_orders) ? data.manufacturing_orders : []).map((order) => [String(order.id), order]));
      setRequests((Array.isArray(data?.shipping_requests) ? data.shipping_requests : []).map((request) => {
        const order = request.request_type === "manufacturing" ? orders.get(String(request.id)) : null;
        return { ...request, thumbnail: order?.image_url || order?.product_image_url || null };
      }));
      setClients(Array.isArray(data?.clients) ? data.clients : []);
      setError("");
    } catch (loadError) {
      setError(loadError?.response?.data?.detail || "Could not load local shipping requests.");
    } finally {
      if (!quiet) setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const visibleRequests = useMemo(() => {
    const query = search.trim().toLowerCase();
    return [...requests]
      .filter((request) => statusFilter === "all" || (statusFilter === "attention" ? !["Shipped", "Delivered", "Cancelled"].includes(request.status) : request.status === (statusFilter === "delivered" ? "Delivered" : "Shipped")))
      .filter((request) => clientFilter === "all" || String(request.service_taker_id) === String(clientFilter))
      .filter((request) => !query || [request.request_no, request.company_name, request.recipient_name, request.item_description, request.shipping_address, request.tracking_number, request.courier, request.shipping_service, request.notes, request.internal_note, shortDate(request.created_at)]
        .some((value) => String(value || "").toLowerCase().includes(query)))
      .sort((left, right) => new Date(right.created_at || 0) - new Date(left.created_at || 0));
  }, [requests, search, clientFilter, statusFilter]);

  const saveRequest = async (event, request) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const weight = String(form.get("shipping_weight_kg") || "").trim();
    const cost = String(form.get("shipping_cost") || "").trim();
    const requestKey = `${request.request_type || "parcel"}-${request.id}`;
    setBusyId(requestKey);
    setError("");
    setNotice("");
    try {
      const endpoint = request.request_type === "manufacturing"
        ? `/service-takers/admin/local-orders/${request.id}/shipping`
        : `/service-takers/admin/shipping-requests/${request.id}`;
      const { data } = await api.patch(endpoint, {
        status: form.get("status"),
        shipping_weight_kg: weight === "" ? null : Number(weight),
        shipping_cost: cost === "" ? 0 : Number(cost),
        courier: String(form.get("courier") || "").trim() || null,
        tracking_number: String(form.get("tracking_number") || "").trim() || null,
        shipping_service: String(form.get("shipping_service") || "").trim() || null,
        internal_note: String(form.get("internal_note") || "").trim() || null,
        ...(request.request_type === "manufacturing" ? { send_tracking_email: form.get("send_tracking_email") === "on" } : {}),
      });
      if (!data || data.id !== request.id) throw new Error("The shipping details were not confirmed by the server.");
      setNotice(`Saved shipping details for ${request.request_no}.`);
      await load(true);
    } catch (saveError) {
      setError(saveError?.response?.data?.detail || saveError?.message || "Could not save parcel details.");
    } finally {
      setBusyId(null);
    }
  };

  const activeCount = requests.filter((request) => !["Shipped", "Delivered", "Cancelled"].includes(request.status)).length;
  const inTransitCount = requests.filter((request) => request.status === "Shipped").length;

  return (
    <main className="local-shipping-page">
      <datalist id="ls-shipping-services"><option value="Express" /><option value="Economy" /><option value="Standard" /></datalist>
      <header className="local-shipping-header">
        <div><h1>Local Shipping</h1><p>Parcel requests and manufacturing deliveries</p></div>
        <div className="alc-header-actions">
          <button type="button" className="alc-primary" disabled={loading || busyId !== null} onClick={() => setShowCreate(true)}>+ Add shipment</button>
          <button type="button" className="alc-secondary" onClick={() => load()} disabled={loading || busyId !== null}>{loading ? "Refreshing…" : "Refresh"}</button>
        </div>
      </header>
      {showCreate && <AdminLocalCreateDialog kind="shipping" clients={clients} initialClientId={clientFilter}
        onClose={() => setShowCreate(false)}
        onCreated={(shipment) => {
          setShowCreate(false);
          setClientFilter(String(shipment.service_taker_id));
          setStatusFilter("all");
          setSearch("");
          setNotice(`Created ${shipment.request_no} for ${shipment.company_name}.`);
          load(true);
        }} />}

      {error && <div className="local-shipping-alert is-error" role="alert">{error}</div>}
      {notice && <div className="local-shipping-alert is-notice" role="status">{notice}</div>}

      <section className="local-shipping-metrics" aria-label="Shipping summary">
        {[['all', 'All requests', requests.length], ['attention', 'Needs attention', activeCount], ['shipped', 'Shipped', inTransitCount], ['delivered', 'Delivered', requests.filter((request) => request.status === 'Delivered').length]].map(([value, label, count]) => (
          <button type="button" key={value} aria-pressed={statusFilter === value} onClick={() => setStatusFilter(value)}><span>{label}</span><strong>{count}</strong></button>
        ))}
      </section>

      <section className="local-shipping-board">
        <div className="local-shipping-tools">
          <div className="local-shipping-list-title"><h2>Parcel requests</h2><p>{visibleRequests.length} shown · Newest first</p></div>
          <div className="local-shipping-filters">
            <input aria-label="Search parcel requests" onChange={(event) => setSearch(event.target.value)} placeholder="Search ID, recipient, item, tracking…" value={search} />
            <select aria-label="Filter by client" onChange={(event) => setClientFilter(event.target.value)} value={clientFilter}>
              <option value="all">All clients</option>
              {clients.map((client) => <option key={client.id} value={client.id}>{client.company_name || client.name || `Client ${client.id}`}</option>)}
            </select>
          </div>
        </div>

        <BulkActions items={visibleRequests.map((request) => ({ ...request, key: `${request.request_type || "parcel"}-${request.id}` }))} selected={selectedRequests} setSelected={setSelectedRequests}
          statuses={["Submitted", "Processing", "Shipped", "Delivered", "Cancelled"]}
          fields={[{ name: "courier", label: "Courier" }, { name: "shipping_weight_kg", label: "Weight per parcel (kg)", type: "number" }, { name: "shipping_cost", label: "Shipping cost per parcel (request currency)", type: "number" }]}
          endpoint={(request) => request.request_type === "manufacturing" ? `/service-takers/admin/local-orders/${request.id}/shipping` : `/service-takers/admin/shipping-requests/${request.id}`}
          onRefresh={() => load(true)} onBusyChange={(value) => setBusyId(value ? "bulk" : null)} disabled={loading || busyId !== null}
          deleteHelp="Permanently delete selected shipping requests, including shipped or delivered parcels and their shipping charges. Client balances will change. For manufacturing deliveries, the manufacturing order stays; its shipping details and charge are removed. This cannot be undone." />
        {loading ? <div className="local-shipping-empty">Loading parcel requests…</div> : visibleRequests.length ? (
          <div className="local-shipping-table-scroll" role="region" aria-label="Shipment table" tabIndex={0}>
            <table className="local-shipping-table">
              <colgroup>
                <col className="ls-select-col" /><col className="ls-date-col" />
                <col className="ls-item-col" /><col className="ls-client-col" /><col className="ls-recipient-col" />
                <col className="ls-tracking-col" /><col className="ls-service-col" /><col className="ls-status-col" /><col className="ls-cost-col" /><col className="ls-note-col" />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col"><span className="ls-sr-only">Select</span></th>
                  <th scope="col">Date <span aria-hidden="true" className="ls-sort-arrow">↓</span></th>
                  <th scope="col">Item / Qty</th>
                  <th scope="col">Service taker</th>
                  <th scope="col">Recipient</th>
                  <th scope="col">Tracking / Courier</th>
                  <th scope="col">Service</th>
                  <th scope="col">Status</th>
                  <th className="ls-cost-heading" scope="col">Cost</th>
                  <th scope="col">Internal note <span title="Visible only to administrators" aria-label="Admin only">🔒</span></th>
                </tr>
              </thead>
              <tbody>
                {visibleRequests.map((request) => {
                  const key = requestKey(request);
                  const expanded = expandedRequests.has(key);
                  const selected = selectedRequests.includes(key);
                  return (
                    <Fragment key={key}>
                      <tr className={`ls-shipment-row ${selected ? "is-selected" : ""} ${expanded ? "is-expanded" : ""}`}>
                        <td className="ls-select-cell">
                          <input className="bulk-row-check" type="checkbox" aria-label={`Select ${request.request_no}`} disabled={busyId !== null}
                            checked={selected} onChange={(event) => setSelectedRequests((current) => event.target.checked ? [...current, key] : current.filter((value) => value !== key))} />
                        </td>
                        <td className="ls-date" title={dateTime(request.created_at)}>{shortDate(request.created_at)}</td>
                        <td>
                          <div className="ls-item">
                            <ParcelThumbnail key={request.thumbnail || "parcel"} imageUrl={request.thumbnail} name={request.item_description} />
                            <div className="ls-item-info">
                              <span className="ls-item-text" title={request.item_description || ""}>{request.item_description || "—"}</span>
                              <small>Qty {request.quantity ?? "—"}</small>
                            </div>
                          </div>
                        </td>
                        <td><span className="ls-client-name" title={request.company_name || ""}>{request.company_name || "Client"}</span></td>
                        <td>
                          <button type="button" className="ls-recipient-toggle" aria-expanded={expanded} aria-controls={`shipment-details-${key}`} onClick={() => toggleRequest(key)} aria-label={`${expanded ? "Close" : "Open"} shipping details for ${request.recipient_name || request.request_no}`}>
                            <svg className="ls-recipient-chevron" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6" /></svg>
                            <span className="ls-recipient-name">{request.recipient_name || "—"}</span>
                          </button>
                          <PackageCopy request={request} />
                        </td>
                        <td>
                          <div className="ls-tracking">
                            <span className={request.tracking_number ? "ls-tracking-number" : "ls-muted"} title={request.tracking_number || ""}>{request.tracking_number || "Not assigned"}</span>
                            {request.courier && <small title={request.courier}>{request.courier}</small>}
                          </div>
                        </td>
                        <td><span className={request.shipping_service ? "ls-service-text" : "ls-muted"}>{request.shipping_service || "—"}</span></td>
                        <td><span className={`local-shipping-status is-${String(request.status || "Submitted").toLowerCase()}`}>{request.status || "Submitted"}</span></td>
                        <td className="ls-cost-cell">{Number(request.shipping_cost || 0) > 0 ? amount(request.shipping_cost, request.currency || "PKR") : <span className="ls-muted">—</span>}</td>
                        <td><span className={request.internal_note ? "ls-note-text" : "ls-muted"} title={request.internal_note || ""}>{request.internal_note || "—"}</span></td>
                      </tr>
                      <tr className="ls-detail-row" id={`shipment-details-${key}`} hidden={!expanded}>
                        <td colSpan={10}>
                          {expanded && (
                <div className="local-shipping-expanded">
                <div className="local-shipping-details">
                  <div className="is-wide"><span>Request information</span><strong>{request.request_no}<br />{request.request_type === "manufacturing" ? `Manufacturing order · ${request.manufacturing_status || "In progress"}` : "Parcel request"}<br />Submitted {dateTime(request.created_at)}</strong></div>
                  <div><span>Recipient</span><strong>{request.recipient_name}</strong></div>
                  <div><span>Parcel details</span><strong>{request.item_description} · Quantity {request.quantity}</strong></div>
                  <div className="is-wide"><span>Shipping address</span><strong>{request.shipping_address}</strong></div>
                  {request.notes && <div className="is-wide"><span>Client notes</span><strong>{request.notes}</strong></div>}
                </div>
                <form className="local-shipping-admin-form" key={`${request.request_type || "parcel"}-${request.id}-${request.updated_at || ""}`} onSubmit={(event) => saveRequest(event, request)}>
                  <label>Shipping status<select defaultValue={request.status || "Submitted"} name="status"><option>Submitted</option><option>Processing</option><option>Shipped</option><option>Delivered</option><option>Cancelled</option></select></label>
                  <label>Weight (kg)<input defaultValue={request.shipping_weight_kg ?? ""} min="0" name="shipping_weight_kg" placeholder="Enter weight" step="0.01" type="number" /></label>
                  <label>Shipping cost ({request.currency || "PKR"})<input defaultValue={request.shipping_cost || ""} min="0" name="shipping_cost" placeholder="Optional" step="0.01" type="number" /></label>
                  <label>Courier<input defaultValue={request.courier || ""} maxLength="160" name="courier" placeholder="e.g. TCS" /></label>
                  <label>Shipping service<input defaultValue={request.shipping_service || ""} list="ls-shipping-services" maxLength="100" name="shipping_service" placeholder="Express / Economy" /></label>
                  <label>Tracking number<input defaultValue={request.tracking_number || ""} maxLength="200" name="tracking_number" placeholder="Enter after dispatch" /></label>
                  <label className="ls-wide-field">Internal note (admin only)<textarea defaultValue={request.internal_note || ""} maxLength={4000} name="internal_note" rows={2} placeholder="Add a private note…" /></label>
                  {request.request_type === "manufacturing" && <label className="local-order-email-choice"><input type="checkbox" name="send_tracking_email" />Send tracking email to service taker</label>}
                  <div className="local-shipping-form-actions"><strong>{Number(request.shipping_cost || 0) > 0 ? amount(request.shipping_cost, request.currency || "PKR") : "Cost not set"}</strong><button disabled={busyId !== null} type="submit">{busyId === `${request.request_type || "parcel"}-${request.id}` ? "Saving…" : "Save shipping details"}</button></div>
                </form>
                </div>
                          )}
                        </td>
                      </tr>
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : <div className="local-shipping-empty">{requests.length ? "No parcel requests match these filters." : "No client parcel requests yet. New requests will appear here."}</div>}
      </section>
    </main>
  );
}
