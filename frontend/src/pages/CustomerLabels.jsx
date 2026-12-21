import { useEffect, useRef, useState } from "react";
import { API_BASE_URL } from "../api/api";
import { getAccessToken } from "../api/auth";
import "./CustomerLabels.css";

const carriers = ["UPS", "USPS", "FedEx", "DHL", "Royal Mail", "Other"];
const carrierLogo = {UPS:"https://cdn.simpleicons.org/ups/351C15",USPS:"https://cdn.simpleicons.org/usps/333366",FedEx:"https://cdn.simpleicons.org/fedex/4D148C",DHL:"https://cdn.simpleicons.org/dhl/D40511","Royal Mail":"https://cdn.simpleicons.org/royalmail/DA291C"};
const columns = [
  ["name", "Customer name", 160], ["company", "Company", 240], ["notes", "Note", 1000],
  ["address", "Street address", 600], ["city_state", "City & state", 160],
  ["zip_code", "ZIP code", 30], ["address_check", "Address check", 240],
];
function parseExcelPaste(text) {
  const lines = text.replace(/\r/g, "").split("\n").filter(line => line.trim());
  const aliases = { "no.": "number", no: "number", number: "number", "customer name": "name", name: "name", "company / note": "company", company: "company", note: "notes", notes: "notes", "street address": "address", address: "address", "city & state": "city_state", "city/state": "city_state", "zip code": "zip_code", zip: "zip_code", "address check": "address_check", courier: "courier" };
  let index = lines.findIndex(line => line.split("\t").some(cell => aliases[cell.trim().toLowerCase()] === "number") && line.split("\t").some(cell => aliases[cell.trim().toLowerCase()] === "name"));
  if (index < 0) throw new Error("Include the Excel header row (No. and Customer name).");
  const fields = lines[index].split("\t").map(cell => aliases[cell.trim().toLowerCase()]);
  const rows = [];
  for (const line of lines.slice(index + 1)) {
    const cells = line.split("\t");
    const raw = cells[fields.indexOf("number")]?.trim();
    if (!raw) continue;
    if (!/^\\d+$/.test(raw) || Number(raw) < 1) throw new Error("Use positive row numbers.");
    const row = {number: Number(raw)};
    fields.forEach((field, i) => { if (field && field !== "number") row[field] = (cells[i] || "").trim(); });
    if (rows.some(r => r.number === row.number)) throw new Error("Duplicate row number " + raw);
    rows.push(row);
  }
  if (!rows.length) throw new Error("No numbered customers found.");
  return rows;
}
const numberText = (n) => String(n).padStart(2, "0");
// Imported rows can contain escaped newline markers instead of an actual courier name.
const cleanCourier = (value) => { const text = String(value || "").replace(/\\+[nr]/gi, " ").replace(/[\\r\\n]+/g, " ").replace(/\s+/g, " ").trim(); return carriers.find(name => name.toLowerCase() === text.toLowerCase()) || ""; };
const recentKey = "hisbenew.labels.recent.v1";
const getToken = () => {
  const explicit = new URLSearchParams(location.hash.slice(1)).get("batch");
  if (explicit) return explicit;
  if (new URLSearchParams(location.search).has("view")) return "";
  try { return localStorage.getItem(recentKey) || ""; } catch { return ""; }
};
const remember = (value) => { try { localStorage.setItem(recentKey, value); } catch {} };
const forget = () => { try { localStorage.removeItem(recentKey); } catch {} };
const linkFor = (token) => location.origin + "/labels#batch=" + token;

async function request(path, token, options = {}, staff = false) {
  const headers = new Headers(options.headers);
  headers.set(staff ? "Authorization" : "X-Label-Token", staff ? "Bearer " + token : token);
  try { const actor = sessionStorage.getItem("hisbenew.labels.actor") || ""; if (actor) headers.set("X-Label-User", actor); } catch {}
  const response = await fetch(API_BASE_URL + path, { ...options, headers, cache: "no-store" });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    const error = new Error(typeof body.detail === "string" ? body.detail : "Request failed. Please try again.");
    error.status = response.status;
    throw error;
  }
  return response;
}

export default function CustomerLabels() {
  const [token, setToken] = useState(() => new URLSearchParams(location.hash.slice(1)).get("batch") || "");
  const [isPublic, setIsPublic] = useState(false);
  const [batch, setBatch] = useState(null);
  const [lists, setLists] = useState([]);
  const [title, setTitle] = useState("");
  const [sharedLink, setSharedLink] = useState("");
  const [carrier, setCarrier] = useState("All");
  const [status, setStatus] = useState("All");
  const [search, setSearch] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [downloadingRow, setDownloadingRow] = useState(null);
  const [downloadNotice, setDownloadNotice] = useState(null);
  const downloadLock = useRef(false);
  const downloadTimer = useRef(null);
  const activeVisit = useRef("");
  const [preview, setPreview] = useState(null);
  const bulkInput = useRef(null);
  const excelInput = useRef(null);
  const pendingSaves = useRef(new Set());
  const dragSource = useRef(null);
  const [dragOver, setDragOver] = useState(null);
  const [activeMobileActions, setActiveMobileActions] = useState(null);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [userName, setUserName] = useState(() => { try { return sessionStorage.getItem("hisbenew.labels.actor") || ""; } catch { return ""; } });
  const [nameDraft, setNameDraft] = useState("");
  const [addressEdit, setAddressEdit] = useState(false);
  const [editingCourier, setEditingCourier] = useState(null);
  const [history, setHistory] = useState([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyFilter, setHistoryFilter] = useState("");
  const erpToken = getAccessToken();

  useEffect(() => {
    document.title = "Shipping Labels | Hisbenew";
    const robots = document.createElement("meta"); robots.name="robots"; robots.content="noindex,nofollow,noarchive"; document.head.appendChild(robots);
    const onHash = () => setToken(getToken());
    window.addEventListener("hashchange", onHash);
    return () => { window.removeEventListener("hashchange", onHash); robots.remove(); };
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
          if (active) { setBatch(data); remember(token); }
        } else { 
          if (!new URLSearchParams(location.search).has("view")) {
            const res = await fetch(API_BASE_URL + "/public-labels/default", { cache: "no-store" });
            if (res.ok) { const data = await res.json(); if (active) { setIsPublic(true); setToken(data.token); } return; }
            if (res.status !== 404) throw new Error("Unable to load the public shipping list.");
            const recent = getToken(); if (recent) { if (active) setToken(recent); return; }
          }
          if (erpToken) {
          const data = await (await request("/label-batches", erpToken, {}, true)).json();
          if (active) {
            setLists(data);
            if (data.length === 1 && !new URLSearchParams(location.search).has("view")) setToken(data[0].token);
          }
          }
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
    event?.preventDefault();
    setBusy(true);
    try {
      const data = await (await request("/label-batches", erpToken, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: title.trim(), rows: pasteOpen ? parseExcelPaste(pasteText) : [] }),
      }, true)).json();
      setTitle(""); setPasteOpen(false); setPasteText("");
      location.hash = "batch=" + data.token;
    } catch (e) { fail(e); }
    finally { setBusy(false); }
  };
  const importExcel = async (event) => {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    setBusy(true);
    try {
      const form = new FormData();
      form.append("title", title.trim() || file.name.replace(/\.xlsx$/i,"").replace(/_/g," "));
      form.append("workbook", file);
      const data = await (await request("/label-batches/import", erpToken, {method: "POST", body: form}, true)).json();
      location.hash = "batch=" + data.token;
      setTitle("");
    } catch (e) { fail(e); }
    finally { setBusy(false); }
  };
  const publish = async () => {
    if (!window.confirm("Publish this list at app.hisbenew.com/labels? Anyone with that web address can see and edit this list and its PDFs.")) return;
    setBusy(true);
    try {
      await request("/label-batches/publish-default", erpToken, {method:"POST",headers:{"X-Label-Token":token}}, true);
      setIsPublic(true); notify("Published at app.hisbenew.com/labels. No sign-in required.");
    } catch(e) { fail(e); } finally { setBusy(false); }
  };
  const copy = async (value = token) => {
    try { await navigator.clipboard.writeText(isPublic && value===token ? location.origin + "/labels" : linkFor(value)); notify("Customer link copied. Anyone with this link can edit and download this batch."); }
    catch { window.prompt("Copy this customer link:", isPublic && value===token ? location.origin + "/labels" : linkFor(value)); }
  };
  const openShared = (event) => {
    event.preventDefault();
    const raw = sharedLink.trim();
    const match = raw.match(/(?:^|[#&]batch=)([a-f0-9]{32}\.[a-f0-9]{64})$/);
    if (!match) { fail(new Error("Paste the private customer link provided to you.")); return; }
    location.hash = "batch=" + match[1];
  };
  const change = (number, values) => setBatch((current) => current && ({
    ...current, slots: current.slots.map((row) => row.number === number ? { ...row, ...values } : row),
  }));
  const save = async (number, field, value) => {
    const work = request("/public-labels/slots/" + number, token, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ [field]: value }),
      });
    pendingSaves.current.add(work);
    try { await work; notify("Changes saved."); }
    catch (e) { fail(e); }
    finally { pendingSaves.current.delete(work); }
  };
  const move = async (source, target) => {
    if (busy || source === target || target < 1 || false) return;
    setBusy(true);
    try {
      await Promise.all([...pendingSaves.current]);
      const data = await (await request("/public-labels/move", token, {
        method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({source,target})
      })).json();
      setBatch(current => ({...current,slots:data.slots}));
      notify("Row " + numberText(source) + " moved to " + numberText(target) + ". PDF and customer details moved together.");
    } catch (e) { fail(e); }
    finally { setBusy(false); setDragOver(null); dragSource.current = null; }
  };
  const removeRow = async (row) => {
    const description = row.name ? `“${row.name}”` : "row " + numberText(row.number);
    const warning = "Remove " + description + "? This permanently deletes the customer details and" +
      (row.uploaded ? " uploaded PDF label" : " any row data") + ". This cannot be undone."; 
    if (!window.confirm(warning)) return;
    setBusy(true);
    try {
      await Promise.all([...pendingSaves.current]);
      await request("/public-labels/slots/" + row.number, token, {method:"DELETE"});
      const latest = await (await request("/public-labels/batch", token)).json();
      setBatch(latest);
      notify("Row " + numberText(row.number) + " removed.");
    } catch (e) { fail(e); }
    finally { setBusy(false); }
  };
  const uploadOne = async (number, file, onlyMissing = false) => {
    if (!file || !/\.pdf$/i.test(file.name)) throw new Error("Choose a PDF file.");
    if (file.size > 10 * 1024 * 1024) throw new Error(file.name + " exceeds the 10 MB limit.");
    const data = await (await request("/public-labels/slots/" + number + "/pdf" + (onlyMissing ? "?only_missing=true" : ""), token, {
      method: "PUT", headers: { "Content-Type": "application/pdf" }, body: file,
    })).json();
    change(number, { uploaded: data.uploaded, filename: data.filename });
    return !data.skipped;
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
      const match = file.name.match(/^(\\d+)(?:[ _-].*)?\\.pdf$/i);
      if (!match) { issues.push(file.name + ": start filename with its row number"); continue; }
      const number = Number(match[1]);
      if (mapped.has(number)) { issues.push(file.name + ": duplicate number " + numberText(number)); continue; }
      mapped.set(number, file);
    }
    if (issues.length) { fail(new Error(issues.join("; ") + ". No files uploaded; please correct the names.")); return; }
    setBusy(true);
    let count = 0, skipped = 0;
    try {
      // Re-read current state so repeat uploads do not replace PDFs uploaded by someone else.
      const current = await (await request("/public-labels/batch", token)).json();
      setBatch(current);
      let processed = 0;
      for (const [number, file] of mapped) {
        processed++;
        if (current.slots.find(row => row.number === number)?.uploaded) { skipped++; continue; }
        setMessage("Processing label " + numberText(number) + " (" + processed + "/" + mapped.size + ")");
        try { if (await uploadOne(number, file, true)) count++; else skipped++; }
        catch (e) { issues.push(numberText(number) + ": " + e.message); }
      }
      const summary = count + " uploaded; " + skipped + " already uploaded (skipped).";
      if (issues.length) fail(new Error(summary + " " + issues.join("; ")));
      else notify(summary);
    } catch (e) { fail(e); }
    finally { setBusy(false); }
  };
  useEffect(() => () => { if (downloadTimer.current) clearTimeout(downloadTimer.current); }, []);
  const showDownloadNotice = (notice, timeout = 0) => {
    if (downloadTimer.current) clearTimeout(downloadTimer.current);
    setDownloadNotice(notice);
    if (timeout) downloadTimer.current = setTimeout(() => setDownloadNotice(null), timeout);
  };
  const recordActivity = (action, number) => {
    if (!token || !userName) return Promise.resolve();
    return request("/public-labels/activity", token, {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,row_number:number ?? null}),keepalive:true}).catch(e => { console.warn("Unable to record label activity:",e.message); });
  };
  useEffect(() => {
    if (!batch || !token || !userName) return;
    const visitKey = token + ":" + userName;
    if (activeVisit.current === visitKey) return;
    activeVisit.current = visitKey;
    recordActivity("site_entered");
  },[batch?.title,token,userName]);
  const openPdf = async (row, download) => {
    if (download && downloadLock.current) return;
    if (download) {
      downloadLock.current = true;
      setDownloadingRow(row.number);
      showDownloadNotice({phase:"loading", number:row.number, progress:null});
    }
    try {
      let blob;
      // A backend restart or short connection interruption can fail an otherwise valid GET.
      // Only retry the read, never the browser download or activity event.
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          if (download && attempt > 0) showDownloadNotice({phase:"loading", number:row.number, progress:null, retry:attempt});
          const response = await request("/public-labels/slots/" + row.number + "/pdf", token);
          if (download && response.body?.getReader) {
            const total = Number(response.headers.get("Content-Length")) || 0;
            const reader = response.body.getReader(), chunks = [];
            let loaded = 0;
            while (true) {
              const {done, value} = await reader.read();
              if (done) break;
              chunks.push(value); loaded += value.byteLength;
              setDownloadNotice(current => current?.phase === "loading" ? {...current, progress:total ? Math.min(99,Math.round(loaded/total*100)) : null} : current);
            }
            blob = new Blob(chunks,{type:response.headers.get("Content-Type") || "application/pdf"});
          } else blob = await response.blob();
          if (!blob.size || (blob.type && !blob.type.includes("pdf") && blob.type !== "application/octet-stream")) {
            throw new Error("The server did not return a valid PDF. Please try again.");
          }
          break;
        } catch (error) {
          const temporary = error instanceof TypeError || error.status === 408 || error.status === 429 || error.status >= 500;
          if (!temporary || attempt === 2) {
            if (temporary) throw new Error("Connection interrupted. Please check your internet and try again.");
            throw error;
          }
          if (download) showDownloadNotice({phase:"loading",number:row.number,progress:null,retry:attempt + 1});
          await new Promise(resolve => setTimeout(resolve, 900 * (attempt + 1)));
        }
      }
      const url = URL.createObjectURL(blob);
      if (download) {
        const a = document.createElement("a");
        a.href = url; a.download = "Label-" + numberText(row.number) + ".pdf";
        a.style.display = "none";
        document.body.appendChild(a);
        a.click();
        a.remove();
        showDownloadNotice({phase:"success",number:row.number},6000);
        recordActivity("pdf_downloaded",row.number);
        window.setTimeout(() => URL.revokeObjectURL(url), 60000);
      } else {
        setPreview({ url, number: row.number });
        recordActivity("pdf_previewed",row.number);
      }
    } catch (e) {
      if (download) showDownloadNotice({phase:"error",number:row.number,detail:e.message || "Please try again."});
      else fail(e);
    }
    finally { if (download) { downloadLock.current = false; setDownloadingRow(null); } }
  };
  const rows = batch?.slots || [];
  const canMove = !busy && carrier === "All" && status === "All" && !search;
  const uploaded = rows.filter(row => row.uploaded).length;
  const customerCount = rows.filter(row => row.name || row.address).length;
  const assigned = rows.filter(row => row.courier).length;
  const availableCarriers = carriers.filter(name => rows.some(row => cleanCourier(row.courier) === name));
  useEffect(() => {
    if (carrier !== "All" && !availableCarriers.includes(carrier)) setCarrier("All");
  }, [carrier, rows]);
  const editField = (row, key, label, max, placeholder = "", disabled = false) => <input value={row[key] || ""} maxLength={max} placeholder={placeholder} disabled={disabled} aria-label={label+" "+numberText(row.number)} title={key === "notes" && row.notes ? row.notes : undefined} onChange={e => change(row.number,{[key]:e.target.value})} onFocus={e => {e.target.dataset.original=e.target.value;}} onBlur={e => {if(e.target.dataset.original!==e.target.value) save(row.number,key,e.target.value);}}/>;
  const saveName = (event) => { event.preventDefault(); const value = nameDraft.trim(); if (!value) return; try { sessionStorage.setItem("hisbenew.labels.actor", value); } catch {} setUserName(value); };
  
  const loadHistory = async () => { try { const query = historyFilter.trim() ? "?actor=" + encodeURIComponent(historyFilter.trim()) : ""; const data = await (await request("/public-labels/history" + query, token)).json(); setHistory(data.entries || []); setHistoryOpen(true); } catch(e) { fail(e); } };
  const visible = rows.filter(row =>
    (carrier === "All" || cleanCourier(row.courier) === carrier) &&
    (status === "All" || (status === "Uploaded" ? row.uploaded : !row.uploaded)) &&
    (!search || [numberText(row.number), ...columns.map(([key]) => row[key]), row.courier].some(v => String(v || "").toLowerCase().includes(search.toLowerCase())))
  );

  return <div className="cl-page">
    <header className={"cl-header" + (batch ? " cl-command-bar" : "")}>
      {batch ? <div className="cl-command-identity">
        <a href="/labels" className="cl-command-logo" aria-label="Hisbenew shipping labels"><span className="cl-mark">H</span></a>
        <div className="cl-command-title"><span>Hisbenew <i/> Shipping labels</span><h1 title={batch.title}>{batch.title}</h1></div>
      </div> : <a href="/labels" className="cl-brand"><span className="cl-mark">H</span><span>Hisbenew <small>SHIPPING LABELS</small></span></a>}
      {batch && <div className="cl-command-metrics" aria-label="Shipping list statistics">
        <div className="cl-command-metric"><span>Recipients</span><strong>{customerCount}</strong></div>
        <div className="cl-command-metric cl-metric-ready"><span>Labels ready</span><strong>{uploaded}<small>/{rows.length}</small></strong><div className="cl-mini-track"><i style={{width:(rows.length ? uploaded / rows.length * 100 : 0) + "%"}}/></div></div>
        <div className="cl-command-metric cl-metric-missing"><span>Missing</span><strong>{Math.max(0, rows.length-uploaded)}</strong></div>
        <div className="cl-command-metric"><span>Couriers</span><strong>{assigned}</strong></div>
      </div>}
      <div className="cl-header-actions cl-command-controls">
        {batch && <>
          <button className={"cl-button cl-command-button" + (addressEdit ? " cl-command-active" : "")} aria-pressed={addressEdit} aria-label={addressEdit ? "Done editing addresses" : "Edit addresses"} title={addressEdit ? "Done editing addresses" : "Edit addresses"} onClick={() => setAddressEdit(v => !v)} disabled={busy}><span className="cl-control-symbol" aria-hidden="true">{addressEdit ? "✓" : "✎"}</span><span>{addressEdit ? "Done" : "Edit"}</span></button>
          <button className="cl-button cl-command-button" aria-label="History" title="History" onClick={loadHistory}><span className="cl-control-symbol" aria-hidden="true">◷</span><span>History</span></button>
          <button className="cl-button cl-command-button cl-refresh-button" aria-label="Refresh list" title="Refresh list" onClick={refresh} disabled={busy}><span className="cl-control-symbol" aria-hidden="true">↻</span><span className="cl-control-label">Refresh</span></button>
        </>}
        {batch ? <details className="cl-action-menu"><summary className="cl-button cl-primary">Actions ▾</summary><div className="cl-action-menu-panel">{token && erpToken && <a className="cl-button cl-light" href="/labels?view=lists">Batch lists</a>}{batch && erpToken && !isPublic && <button className="cl-button cl-light" onClick={publish} disabled={busy}>Publish main link</button>}<button className="cl-button cl-light" onClick={() => copy()}>Copy link</button><button className="cl-button cl-light" disabled={busy} onClick={() => bulkInput.current.click()}>Bulk upload PDFs</button><input hidden ref={bulkInput} type="file" accept=".pdf,application/pdf" multiple onChange={uploadBulk}/></div></details> : token && erpToken && <a className="cl-button cl-light" href="/labels?view=lists">Batch lists</a>}
      </div>
    </header>
    <main className={"cl-main" + (batch ? " cl-main-compact" : "")}>
      {!batch && <div className="cl-title"><div><h1>Shipping labels</h1><p>Open a private shipping list or create a new customer batch.</p></div></div>}
      {error && <div role="alert" className="cl-message cl-error">{error}</div>}
      {message && <div role="status" className="cl-message">{message}</div>}
      {loading ? <div className="cl-card cl-empty">Loading labels...</div> : !token ? (
        <section className="cl-card cl-list">
          {erpToken ? <>
            <h2>Customer batch lists</h2>
            <form onSubmit={create} className="cl-create">
              <input aria-label="Batch name" placeholder="Customer or shipment name" value={title} onChange={e => setTitle(e.target.value)} required maxLength={120}/>
              <button className="cl-button cl-primary" disabled={busy || !title.trim()}>+ Create customer list</button>
              <button type="button" className="cl-button cl-light" disabled={busy} onClick={() => excelInput.current.click()}>Import Excel (.xlsx)</button>
              <input hidden type="file" accept=".xlsx" ref={excelInput} onChange={importExcel}/>
              <button type="button" className="cl-button cl-light" disabled={busy} onClick={() => {setPasteOpen(true); if (!title) setTitle("Customer Shipping List");}}>Paste Excel rows</button>
            </form>
            {pasteOpen && <div className="cl-import"><label htmlFor="cl-paste">Paste customer rows copied from Excel (including headers)</label><textarea id="cl-paste" value={pasteText} onChange={e => setPasteText(e.target.value)} rows={8} placeholder={"No.\tCustomer name\tCompany / note\tStreet address\tCity & state\tZIP code\tAddress check"}/><div className="cl-actions"><button className="cl-button cl-primary" onClick={create} disabled={busy || !title.trim() || !pasteText.trim()}>Import customer list</button><button className="cl-button cl-light" onClick={() => setPasteOpen(false)}>Cancel</button></div></div>}
            {lists.length ? lists.map(list => <div className="cl-batch" key={list.id}>
              <div><strong>{list.title}</strong><small>{list.uploaded} PDFs uploaded</small></div>
              <a className="cl-button cl-light" href={"#batch=" + list.token}>Open list</a>
              <button className="cl-button cl-light" onClick={() => copy(list.token)}>Copy link</button>
            </div>) : <p className="cl-empty">No lists yet. Create a list to get started.</p>}
          </> : <div className="cl-open"><h2>Open shipping list</h2><p>Paste the private customer link. No account or password required.</p><form onSubmit={openShared} className="cl-create"><input aria-label="Private customer link" placeholder="Paste your shipping list link" value={sharedLink} onChange={e=>setSharedLink(e.target.value)} required/><button className="cl-button cl-primary">Open list</button></form></div>}
        </section>
      ) : batch ? <>
        <section className="cl-card">
          <div className="cl-toolbar cl-unified-toolbar">
            <div className="cl-tabs" aria-label="Label status">{["All", "Uploaded", "Missing"].map(s => <button key={s} className={status===s ? "active" : ""} onClick={() => setStatus(s)}>{s === "All" ? "All labels" : s}<span>{s === "All" ? rows.length : s === "Uploaded" ? uploaded : rows.length-uploaded}</span></button>)}</div>
          <div className="cl-filters cl-inline-filters"><span>Courier</span>{["All", ...availableCarriers].map(c => <button className={carrier===c ? "selected" : ""} key={c} onClick={() => setCarrier(c)}>{c}</button>)}</div>
            <div className="cl-search"><span className="cl-search-icon" aria-hidden="true">⌕</span><input placeholder="Search number, name, address..." aria-label="Search labels" value={search} onChange={e => setSearch(e.target.value)}/>{search && <button className="cl-search-clear" type="button" aria-label="Clear search" onClick={()=>setSearch("")}>×</button>}</div>
          </div>
          <div className="cl-table-wrap">
            <table className="cl-table cl-grid"><thead>
              <tr><th>No.</th><th>Recipient</th><th>Shipping address</th><th>Note</th><th>Courier</th><th>Label PDF</th><th>Actions</th></tr>
            </thead>
              <tbody>{visible.map(row => <tr key={row.number} className={dragOver===row.number ? "cl-drop-target" : ""} onDragOver={e => {if(canMove && dragSource.current !== null){e.preventDefault();setDragOver(row.number);}}} onDrop={e => {e.preventDefault(); if(canMove && dragSource.current !== null) move(dragSource.current,row.number);}}>
                <td className="cl-row-number"><div className={"cl-row-controls " + (activeMobileActions===row.number ? "cl-mobile-actions-open" : "")}><span className="cl-number cl-desktop-number">{numberText(row.number)}</span><button type="button" className="cl-number cl-mobile-actions-toggle" aria-label={"Show actions for row " + numberText(row.number)} aria-expanded={activeMobileActions===row.number} onClick={() => setActiveMobileActions(activeMobileActions===row.number ? null : row.number)}>{numberText(row.number)}</button><div className="cl-reorder">
                  <button type="button" title="Drag to rearrange" aria-label={"Drag row " + numberText(row.number)} draggable={canMove} disabled={!canMove} onDragStart={e => {dragSource.current=row.number; e.dataTransfer.setData("text/plain",String(row.number)); e.dataTransfer.effectAllowed="move";}} onDragEnd={() => {dragSource.current=null;setDragOver(null);}}>&#8942;&#8942;</button>
                  <button type="button" title="Move up" aria-label={"Move row " + numberText(row.number) + " up"} disabled={!canMove || row.number===1} onClick={() => move(row.number,row.number-1)}>&#8593;</button>
                  <button type="button" title="Move down" aria-label={"Move row " + numberText(row.number) + " down"} disabled={!canMove || false} onClick={() => move(row.number,row.number+1)}>&#8595;</button>
                  <button type="button" className="cl-remove-row" title="Remove row" aria-label={"Remove row " + numberText(row.number)} disabled={busy} onClick={() => removeRow(row)}>&#128465;</button>
                </div></div></td>
                <td className="cl-cell cl-recipient"><div className="cl-recipient-name">{editField(row,"name","Customer name",160,"Add customer")}</div>{editField(row,"company","Company",240,"Company")}</td>
                <td className="cl-cell cl-address"><div>{editField(row,"address","Street address",600,"Street address",!addressEdit)}</div><div className="cl-address-details">{editField(row,"city_state","City & state",160,"City & state",!addressEdit)}{editField(row,"zip_code","ZIP code",30,"ZIP",!addressEdit)}</div></td>
                <td className="cl-cell cl-note-cell">{editField(row,"notes","Note",1000,"Add note…")}</td>
                <td className="cl-cell"><div className="cl-courier-cell">{cleanCourier(row.courier) ? <span className={"cl-carrier-thumb cl-carrier-"+cleanCourier(row.courier).toLowerCase().replace(/[^a-z]/g,"")} title={cleanCourier(row.courier)}>{carrierLogo[cleanCourier(row.courier)] && <img src={carrierLogo[cleanCourier(row.courier)]} alt="" onError={e=>{e.currentTarget.style.display="none";}}/>}<span>{cleanCourier(row.courier) === "Royal Mail" ? "RM" : cleanCourier(row.courier).slice(0,2).toUpperCase()}</span></span> : <span className="cl-carrier-empty">—</span>}{editingCourier === row.number ? <select autoFocus value={cleanCourier(row.courier)} aria-label={"Courier "+numberText(row.number)} onChange={e => {change(row.number,{courier:e.target.value});save(row.number,"courier",e.target.value);setEditingCourier(null);}} onBlur={() => setEditingCourier(null)}><option value="">Select courier</option>{carriers.map(c => <option key={c}>{c}</option>)}</select> : <><strong>{cleanCourier(row.courier) || "Not selected"}</strong><button type="button" className="cl-icon-edit" title="Change courier" aria-label="Edit courier" onClick={() => setEditingCourier(row.number)}>✎</button></>}</div></td>
                <td className="cl-file-cell"><div className={row.uploaded ? "cl-file cl-ready" : "cl-file"}>{row.uploaded ? "\u2713 " + row.filename : "No PDF"}</div><label className={"cl-upload " + (busy ? "cl-disabled" : "")}>{row.uploaded ? "Replace" : "+ Upload"}<input type="file" hidden accept=".pdf,application/pdf" disabled={busy} onChange={e => uploadSingle(row,e)}/></label></td>
                <td><div className="cl-actions"><button className="cl-button cl-light" disabled={!row.uploaded} onClick={() => openPdf(row,false)}>Preview</button><button className="cl-button cl-light cl-download-button" disabled={!row.uploaded || downloadingRow !== null} aria-busy={downloadingRow===row.number} onClick={() => openPdf(row,true)}>{downloadingRow===row.number ? <><span className="cl-spinner" aria-hidden="true"/> Downloading…</> : "↓ Download"}</button></div></td>
              </tr>)}</tbody>
            </table>
            {!visible.length && <div className="cl-empty">No labels match these filters.</div>}
          </div>
          <div className="cl-footer cl-footer-inline"><span>Showing {visible.length} of {rows.length} entries</span><div className="cl-add-row"><button className="cl-button cl-primary" disabled={busy} onClick={async () => { try { const added = await (await request("/public-labels/rows", token, {method:"POST"})).json(); const latest = await (await request("/public-labels/batch", token)).json(); setBatch(latest); notify("Row " + numberText(added.number) + " added."); } catch(e) { fail(e); } }}>+ Add Row</button></div></div>
        </section>
      </> : <div className="cl-card cl-empty"><h2>Batch unavailable</h2><p>Ask Hisbenew for a valid customer link.</p><a className="cl-button cl-light" href="/labels?view=lists" onClick={forget}>Back to label workspace</a></div>}
    </main>
    {downloadNotice && <aside className={"cl-download-toast cl-toast-"+downloadNotice.phase} role={downloadNotice.phase==="error" ? "alert" : "status"} aria-live="polite">
      <div className="cl-toast-icon" aria-hidden="true">{downloadNotice.phase==="loading" ? <span className="cl-spinner"/> : downloadNotice.phase==="success" ? "✓" : "!"}</div>
      <div className="cl-toast-content">
        <strong>{downloadNotice.phase==="loading" ? "Download requested" : downloadNotice.phase==="success" ? "Download started" : "Download failed"}</strong>
        <span>{downloadNotice.phase==="loading" ? (downloadNotice.retry ? "Reconnecting to download Label " : "Downloading Label ")+numberText(downloadNotice.number)+".pdf"+(downloadNotice.progress!==null ? " · "+downloadNotice.progress+"%" : "…") : downloadNotice.phase==="success" ? "Label "+numberText(downloadNotice.number)+".pdf · Check your browser downloads." : downloadNotice.detail}</span>
        {downloadNotice.phase==="loading" && <div className={"cl-toast-progress"+(downloadNotice.progress===null ? " cl-indeterminate" : "")}><i style={downloadNotice.progress!==null ? {width:downloadNotice.progress+"%"} : undefined}/></div>}
      </div>
      {downloadNotice.phase!=="loading" && <button type="button" onClick={()=>showDownloadNotice(null)} className="cl-toast-dismiss" aria-label="Dismiss download notification">×</button>}
    </aside>}
    {!userName && <div className="cl-modal-backdrop cl-name-backdrop"><section className="cl-modal cl-name-modal" role="dialog" aria-modal="true" aria-label="Enter your name"><h2>Who is using this shipping list?</h2><p>Enter your name to record your visit and activity in the shared history.</p><form onSubmit={saveName}><input autoFocus value={nameDraft} onChange={e=>setNameDraft(e.target.value)} maxLength={80} placeholder="Your full name" required/><button className="cl-button cl-primary" type="submit" disabled={!nameDraft.trim()}>Continue</button></form></section></div>}
    {historyOpen && <div className="cl-modal-backdrop" onClick={()=>setHistoryOpen(false)}><section className="cl-modal cl-history-modal" role="dialog" aria-modal="true" aria-label="History" onClick={e=>e.stopPropagation()}><header><h2>Activity history</h2><button className="cl-button cl-light" onClick={()=>setHistoryOpen(false)}>Close</button></header><div className="cl-history-filter"><input placeholder="Filter by person's name" value={historyFilter} onChange={e=>setHistoryFilter(e.target.value)}/><button className="cl-button cl-primary" onClick={loadHistory}>Filter</button></div><div className="cl-history-list">{history.length ? history.map((item,i)=><article key={i}><strong>{item.actor}</strong><span>{{site_entered:"Visited page",pdf_previewed:"Previewed label",pdf_downloaded:"Download started",pdf_opened:"Opened PDF",pdf_uploaded:"Uploaded PDF",pdf_replaced:"Replaced PDF",row_moved:"Moved row",row_added:"Added row",row_deleted:"Deleted row",field_updated:"Edited field"}[item.action] || item.action.replaceAll("_"," ")}{item.row_number ? " · No. "+numberText(item.row_number) : ""}{item.field && item.field!=="pdf" ? " · "+item.field.replaceAll("_"," ") : ""}</span><small>{(item.old_value != null || item.new_value != null) && <>{item.old_value || "—"} → {item.new_value || "—"} · </>}{new Date(item.created).toLocaleString()}</small></article>) : <p>No activity recorded yet.</p>}</div></section></div>}
    {preview && <div className="cl-modal-backdrop" onClick={() => setPreview(null)}><section className="cl-modal" role="dialog" aria-modal="true" aria-label="PDF label preview" onClick={e => e.stopPropagation()}>
      <header className="cl-pdf-toolbar"><h2>Label {numberText(preview.number)} <span>PDF preview</span></h2><a className="cl-button cl-light cl-pdf-open" href={preview.url} target="_blank" rel="noopener noreferrer" onClick={()=>recordActivity("pdf_opened",preview.number)}>Open PDF ↗</a><a className="cl-button cl-light" href={preview.url} download={"Label-"+numberText(preview.number)+".pdf"} onClick={()=>{showDownloadNotice({phase:"success",number:preview.number},6000);recordActivity("pdf_downloaded",preview.number);}}>↓ Download</a><button className="cl-button cl-light" onClick={() => setPreview(null)}>Close</button></header>
      <div className="cl-pdf-stage"><iframe className="cl-pdf-frame" title={"Label " + numberText(preview.number)} src={preview.url+"#toolbar=1&navpanes=0&zoom=100"} referrerPolicy="no-referrer"/></div>
    </section></div>}
  </div>;
}
