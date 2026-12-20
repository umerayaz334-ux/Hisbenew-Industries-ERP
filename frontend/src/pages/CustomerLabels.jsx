import { useEffect, useRef, useState } from "react";
import { API_BASE_URL } from "../api/api";
import { getAccessToken } from "../api/auth";
import "./CustomerLabels.css";

const carriers = ["UPS", "USPS", "FedEx", "DHL", "Royal Mail", "Other"];
const numberText = (n) => String(n).padStart(2, "0");
const getToken = () => new URLSearchParams(location.hash.slice(1)).get("batch") || "";
const linkFor = (token) => location.origin + "/labels#batch=" + token;

async function request(path, token, options = {}, staff = false) {
  const headers = new Headers(options.headers);
  headers.set(staff ? "Authorization" : "X-Label-Token", staff ? "Bearer " + token : token);
  const response = await fetch(API_BASE_URL + path, { ...options, headers, cache: "no-store" });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(typeof body.detail === "string" ? body.detail : "Request failed. Please try again.");
  }
  return response;
}

export default function CustomerLabels() {
  const [token, setToken] = useState(getToken);
  const [batch, setBatch] = useState(null);
  const [lists, setLists] = useState([]);
  const [title, setTitle] = useState("");
  const [carrier, setCarrier] = useState("All");
  const [status, setStatus] = useState("All");
  const [search, setSearch] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(null);
  const bulkInput = useRef(null);
  const erpToken = getAccessToken();

  useEffect(() => {
    document.title = "Shipping Labels | Hisbenew";
    const onHash = () => setToken(getToken());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  useEffect(() => {
    let active = true;
    setBatch(null);
    setLoading(true);
    setError("");
    setMessage("");
    setCarrier("All"); setStatus("All"); setSearch("");
    const load = async () => {
      try {
        if (token) {
          const data = await (await request("/public-labels/batch", token)).json();
          if (active) setBatch(data);
        } else if (erpToken) {
          const data = await (await request("/label-batches", erpToken, {}, true)).json();
          if (active) setLists(data);
        }
      } catch (e) { if (active) setError(e.message); }
      finally { if (active) setLoading(false); }
    };
    load();
    return () => { active = false; };
  }, [token, erpToken]);

  useEffect(() => () => { if (preview?.url) URL.revokeObjectURL(preview.url); }, [preview]);

  const notify = (text) => { setMessage(text); setError(""); };
  const fail = (e) => { setError(e.message || String(e)); setMessage(""); };
  const refresh = async () => {
    try { setBatch(await (await request("/public-labels/batch", token)).json()); notify("List refreshed."); }
    catch (e) { fail(e); }
  };
  const create = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      const data = await (await request("/label-batches", erpToken, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: title.trim() }),
      }, true)).json();
      setTitle("");
      location.hash = "batch=" + data.token;
    } catch (e) { fail(e); }
    finally { setBusy(false); }
  };
  const copy = async (value = token) => {
    try { await navigator.clipboard.writeText(linkFor(value)); notify("Customer link copied. Anyone with this link can edit and download this batch."); }
    catch { window.prompt("Copy this customer link:", linkFor(value)); }
  };
  const change = (number, values) => setBatch((current) => current && ({
    ...current, slots: current.slots.map((row) => row.number === number ? { ...row, ...values } : row),
  }));
  const save = async (number, field, value) => {
    try {
      await request("/public-labels/slots/" + number, token, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ [field]: value }),
      });
      notify("Changes saved.");
    } catch (e) { fail(e); }
  };
  const uploadOne = async (number, file) => {
    if (!file || !/\.pdf$/i.test(file.name)) throw new Error("Choose a PDF file.");
    if (file.size > 10 * 1024 * 1024) throw new Error(file.name + " exceeds the 10 MB limit.");
    const data = await (await request("/public-labels/slots/" + number + "/pdf", token, {
      method: "PUT", headers: { "Content-Type": "application/pdf" }, body: file,
    })).json();
    change(number, { uploaded: data.uploaded, filename: data.filename });
  };
  const uploadSingle = async (row, event) => {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    if (row.uploaded && !window.confirm("Replace label " + numberText(row.number) + "?")) return;
    setBusy(true);
    try { await uploadOne(row.number, file); notify("Label " + numberText(row.number) + " uploaded."); }
    catch (e) { fail(e); }
    finally { setBusy(false); }
  };
  const uploadBulk = async (event) => {
    const files = [...event.target.files];
    event.target.value = "";
    if (!files.length || !batch) return;
    const mapped = new Map(), issues = [];
    for (const file of files) {
      const match = file.name.match(/^(0?[1-9]|[1-4][0-9]|50)(?:[ _-].*)?\.pdf$/i);
      if (!match) { issues.push(file.name + ": use a number 01–50 at the start"); continue; }
      const number = Number(match[1]);
      if (mapped.has(number)) { issues.push(file.name + ": duplicate number " + numberText(number)); continue; }
      mapped.set(number, file);
    }
    if (issues.length) { fail(new Error(issues.join("; ") + ". No files uploaded; please correct the names.")); return; }
    if ([...mapped.keys()].some(n => batch.slots[n - 1].uploaded) &&
        !window.confirm("Some numbered labels already have PDFs. Replace those PDFs?")) return;
    setBusy(true);
    let count = 0;
    for (const [number, file] of mapped) {
      setMessage("Uploading " + numberText(number) + " (" + (count + 1) + "/" + mapped.size + ")");
      try { await uploadOne(number, file); count++; }
      catch (e) { issues.push(numberText(number) + ": " + e.message); }
    }
    setBusy(false);
    if (issues.length) fail(new Error(count + " uploaded. " + issues.join("; ")));
    else notify(count + " labels uploaded successfully.");
  };
  const openPdf = async (row, download) => {
    try {
      const response = await request("/public-labels/slots/" + row.number + "/pdf", token);
      const url = URL.createObjectURL(await response.blob());
      if (download) {
        const a = document.createElement("a");
        a.href = url; a.download = numberText(row.number) + ".pdf"; a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } else setPreview({ url, number: row.number });
    } catch (e) { fail(e); }
  };
  const rows = batch?.slots || [];
  const uploaded = rows.filter(row => row.uploaded).length;
  const visible = rows.filter(row =>
    (carrier === "All" || row.courier === carrier) &&
    (status === "All" || (status === "Uploaded" ? row.uploaded : !row.uploaded)) &&
    (!search || [numberText(row.number), row.name, row.address, row.courier].some(v => v.toLowerCase().includes(search.toLowerCase())))
  );

  return <div className="cl-page">
    <header className="cl-header">
      <a href="/labels" className="cl-brand"><span className="cl-mark">H</span><span>HISBENEW <small>INDUSTRIES</small></span></a>
      <div className="cl-header-actions">
        {token && erpToken && <a className="cl-button cl-light" href="/labels">Batch lists</a>}
        {batch && <>
          <button className="cl-button cl-light" onClick={() => copy()}>Copy customer link</button>
          <button className="cl-button cl-primary" disabled={busy} onClick={() => bulkInput.current.click()}>↑ Bulk upload PDFs</button>
          <input hidden ref={bulkInput} type="file" accept=".pdf,application/pdf" multiple onChange={uploadBulk}/>
        </>}
      </div>
    </header>
    <main className="cl-main">
      <div className="cl-title">
        <div><div className="cl-eyebrow">SHIPPING LABELS</div><h1>{batch ? batch.title : "Label workspace"}</h1>
          <p>{batch ? "Upload and manage numbered shipping labels in this shared list." : "Create a list for each customer and share its private upload link."}</p></div>
        {batch && <div className="cl-progress"><strong>{uploaded}<span> / 50</span></strong><div>PDFs uploaded</div><div className="cl-track"><i style={{width: (uploaded / 50 * 100) + "%"}}/></div></div>}
      </div>
      {error && <div role="alert" className="cl-message cl-error">{error}</div>}
      {message && <div role="status" className="cl-message">{message}</div>}
      {loading ? <div className="cl-card cl-empty">Loading labels…</div> : !token ? (
        <section className="cl-card cl-list">
          {erpToken ? <>
            <h2>Customer batch lists</h2>
            <form onSubmit={create} className="cl-create">
              <input aria-label="Batch name" placeholder="Customer or shipment name" value={title} onChange={e => setTitle(e.target.value)} required maxLength={120}/>
              <button className="cl-button cl-primary" disabled={busy || !title.trim()}>+ Create 50-label list</button>
            </form>
            {lists.length ? lists.map(list => <div className="cl-batch" key={list.id}>
              <div><strong>{list.title}</strong><small>{list.uploaded}/50 PDFs uploaded</small></div>
              <a className="cl-button cl-light" href={"#batch=" + list.token}>Open list</a>
              <button className="cl-button cl-light" onClick={() => copy(list.token)}>Copy link</button>
            </div>) : <p className="cl-empty">No lists yet. Create a list to get started.</p>}
          </> : <div className="cl-empty"><h2>Open your customer link</h2><p>Customers: open the link supplied by Hisbenew. Team members: sign in to the ERP, then return here and refresh to create and manage lists.</p><a className="cl-button cl-primary" href="/login" target="_blank" rel="noopener noreferrer">Sign in to ERP</a></div>}
        </section>
      ) : batch ? <>
        <section className="cl-card">
          <div className="cl-toolbar">
            <div className="cl-tabs" aria-label="Label status">{["All", "Uploaded", "Missing"].map(s => <button key={s} className={status===s ? "active" : ""} onClick={() => setStatus(s)}>{s === "All" ? "All labels" : s}<span>{s === "All" ? 50 : s === "Uploaded" ? uploaded : 50-uploaded}</span></button>)}</div>
            <div className="cl-search"><input placeholder="Search number, name, address…" aria-label="Search labels" value={search} onChange={e => setSearch(e.target.value)}/><button className="cl-button cl-light" onClick={refresh} disabled={busy}>Refresh</button></div>
          </div>
          <div className="cl-filters"><span>Courier</span>{["All", ...carriers, ""].map(c => <button className={carrier===c ? "selected" : ""} key={c || "unassigned"} onClick={() => setCarrier(c)}>{c || "Unassigned"}</button>)}</div>
          <div className="cl-table-wrap">
            <table className="cl-table"><thead><tr><th>No.</th><th>Customer name</th><th>Address</th><th>Courier</th><th>Label PDF</th><th>Actions</th></tr></thead>
              <tbody>{visible.map(row => <tr key={row.number}>
                <td><span className="cl-number">{numberText(row.number)}</span></td>
                <td><input value={row.name} maxLength={160} aria-label={"Name " + numberText(row.number)} placeholder="Customer name" onChange={e => change(row.number, {name: e.target.value})} onBlur={e => save(row.number, "name", e.target.value)}/></td>
                <td><textarea value={row.address} maxLength={600} aria-label={"Address " + numberText(row.number)} placeholder="Shipping address" rows={2} onChange={e => change(row.number, {address: e.target.value})} onBlur={e => save(row.number, "address", e.target.value)}/></td>
                <td><select value={row.courier} aria-label={"Courier " + numberText(row.number)} onChange={e => { change(row.number, {courier: e.target.value}); save(row.number, "courier", e.target.value); }}><option value="">Select courier</option>{carriers.map(c => <option key={c}>{c}</option>)}</select></td>
                <td><div className={row.uploaded ? "cl-file cl-ready" : "cl-file"}>{row.uploaded ? "✓ " + row.filename : "No PDF"}</div><label className={"cl-upload " + (busy ? "cl-disabled" : "")}>{row.uploaded ? "Replace" : "+ Upload PDF"}<input type="file" hidden accept=".pdf,application/pdf" disabled={busy} onChange={e => uploadSingle(row,e)}/></label></td>
                <td><div className="cl-actions"><button className="cl-button cl-light" disabled={!row.uploaded} onClick={() => openPdf(row,false)}>Preview</button><button className="cl-button cl-light" disabled={!row.uploaded} onClick={() => openPdf(row,true)}>↓ Download</button></div></td>
              </tr>)}</tbody>
            </table>
            {!visible.length && <div className="cl-empty">No labels match these filters.</div>}
          </div>
          <div className="cl-footer">Showing {visible.length} of 50 labels <span>Bulk upload: name files 01.pdf through 50.pdf (10 MB max per PDF).</span></div>
        </section>
      </> : <div className="cl-card cl-empty"><h2>Batch unavailable</h2><p>Ask Hisbenew for a valid customer link.</p><a className="cl-button cl-light" href="/labels">Back to label workspace</a></div>}
    </main>
    {preview && <div className="cl-modal-backdrop" onClick={() => setPreview(null)}><section className="cl-modal" role="dialog" aria-modal="true" aria-label="PDF label preview" onClick={e => e.stopPropagation()}>
      <header><h2>Label {numberText(preview.number)} — PDF preview</h2><a className="cl-button cl-light" href={preview.url} download={numberText(preview.number)+".pdf"}>Download PDF</a><button className="cl-button cl-light" onClick={() => setPreview(null)}>Close ×</button></header>
      <iframe title={"Label " + numberText(preview.number)} src={preview.url} referrerPolicy="no-referrer"/>
    </section></div>}
  </div>;
}


