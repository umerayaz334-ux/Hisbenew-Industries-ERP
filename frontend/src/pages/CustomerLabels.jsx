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
const activityLabels = {
  site_entered:"Entered workspace",site_left:"Left workspace",pdf_preview_requested:"Requested preview",
  pdf_previewed:"Previewed label",pdf_download_requested:"Requested download",pdf_downloaded:"Download started",
  pdf_opened:"Opened PDF",pdf_preview_closed:"Closed preview",pdf_preview_failed:"Preview failed",
  pdf_download_failed:"Download failed",pdf_uploaded:"Uploaded PDF",pdf_replaced:"Replaced PDF",
  row_moved:"Moved row",row_added:"Added row",row_deleted:"Deleted row",field_updated:"Edited field",
  filter_status:"Changed label filter",filter_courier:"Changed courier filter",search_used:"Searched labels",
  search_cleared:"Cleared search",edit_enabled:"Enabled editing",edit_disabled:"Finished editing",
  list_refreshed:"Refreshed list",history_opened:"Opened history",history_closed:"Closed history",
  link_copied:"Copied list link",bulk_upload_started:"Started bulk upload",bulk_upload_finished:"Finished bulk upload",
  upload_failed:"Upload failed"
};
const activityKind = action => action.startsWith("pdf_") ? (action.includes("upload") || action.includes("replace") ? "upload" : "pdf") : action.startsWith("site_") ? "visit" : /row_|field_|edit_/.test(action) ? "change" : /upload/.test(action) ? "upload" : "nav";
const activityIcon = {visit:"↗",pdf:"▤",change:"✎",upload:"↑",nav:"•"};
const initials = name => String(name || "?").trim().split(/\s+/).slice(0,2).map(n=>n[0]?.toUpperCase()).join("");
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
  const [previewPage,setPreviewPage] = useState(1);
  const [previewFit,setPreviewFit] = useState("label");
  const [previewImage,setPreviewImage] = useState(null);
  const [previewPages,setPreviewPages] = useState(1);
  const [previewLoading,setPreviewLoading] = useState(false);
  const [previewError,setPreviewError] = useState("");
  const previewRecorded=useRef(null);
  const bulkInput = useRef(null);
  const excelInput = useRef(null);
  const pendingSaves = useRef(new Set());
  const dragSource = useRef(null);
  const [dragOver, setDragOver] = useState(null);
  const [activeMobileActions, setActiveMobileActions] = useState(null);
  const [isMobile,setIsMobile] = useState(()=>window.matchMedia("(max-width:760px)").matches);
  useEffect(()=>{const media=window.matchMedia("(max-width:760px)");const sync=()=>setIsMobile(media.matches);sync();if(media.addEventListener)media.addEventListener("change",sync);else media.addListener(sync);return()=>{if(media.removeEventListener)media.removeEventListener("change",sync);else media.removeListener(sync);};},[]);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [userName, setUserName] = useState(() => { try { return sessionStorage.getItem("hisbenew.labels.actor") || ""; } catch { return ""; } });
  const [nameDraft, setNameDraft] = useState("");
  const [addressEdit, setAddressEdit] = useState(false);
  const [editingCourier, setEditingCourier] = useState(null);
  const [history, setHistory] = useState([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyFilter, setHistoryFilter] = useState("");
  const [historyPeople,setHistoryPeople] = useState([]);
  const [peopleSearch,setPeopleSearch] = useState("");
  const peoplePicker=useRef(null);
  const [historyCategory, setHistoryCategory] = useState("");
  const [historyRow, setHistoryRow] = useState("");
  const historyFetchId=useRef(0);
  const [historyLoadError,setHistoryLoadError]=useState("");
  const [historyLoading, setHistoryLoading] = useState(false);
  const [pinOpen,setPinOpen] = useState(false);
  const [pinDraft,setPinDraft] = useState("");
  const [pinError,setPinError] = useState("");
  const historyPin = useRef("");
  const [activityWarning,setActivityWarning] = useState(false);
  const historyOptions = useRef({actor:"",category:"",row:""});
  const searchTimer = useRef(null);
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
    try { setBatch(await (await request("/public-labels/batch", token)).json()); notify("List refreshed."); recordActivity("list_refreshed"); }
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
    try { await navigator.clipboard.writeText(isPublic && value===token ? location.origin + "/labels" : linkFor(value)); notify("Customer link copied."); if (value===token) recordActivity("link_copied"); }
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
    if (!addressEdit) return;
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
    catch (e) { recordActivity("upload_failed",row.number); fail(e); }
    finally { setBusy(false); }
  };
  const uploadBulk = async (event) => {
    const files = [...event.target.files];
    event.target.value = "";
    if (!files.length || !batch) return;
    recordActivity("bulk_upload_started",null,files.length+" files selected");
    const mapped = new Map(), issues = [];
    for (const file of files) {
      const match = file.name.match(/^(\\d+)(?:[ _-].*)?\\.pdf$/i);
      if (!match) { issues.push(file.name + ": start filename with its row number"); continue; }
      const number = Number(match[1]);
      if (mapped.has(number)) { issues.push(file.name + ": duplicate number " + numberText(number)); continue; }
      mapped.set(number, file);
    }
    if (issues.length) { recordActivity("bulk_upload_finished",null,"No files uploaded: invalid numbering"); fail(new Error(issues.join("; ") + ". No files uploaded; please correct the names.")); return; }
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
        catch (e) { recordActivity("upload_failed",number); issues.push(numberText(number) + ": " + e.message); }
      }
      const summary = count + " uploaded; " + skipped + " already uploaded (skipped).";
      recordActivity("bulk_upload_finished",null,summary + (issues.length ? " "+issues.length+" failed." : ""));
      if (issues.length) fail(new Error(summary + " " + issues.join("; ")));
      else notify(summary);
    } catch (e) {recordActivity("bulk_upload_finished",null,"Bulk upload interrupted"); fail(e); }
    finally { setBusy(false); }
  };
  useEffect(() => () => { if (downloadTimer.current) clearTimeout(downloadTimer.current); }, []);
  const showDownloadNotice = (notice, timeout = 0) => {
    if (downloadTimer.current) clearTimeout(downloadTimer.current);
    setDownloadNotice(notice);
    if (timeout) downloadTimer.current = setTimeout(() => setDownloadNotice(null), timeout);
  };
  const recordActivity = async (action, number, detail) => {
    if (!token || !userName) return;
    const id = typeof crypto.randomUUID === "function" ? crypto.randomUUID() : Date.now()+"-"+Math.random().toString(36).slice(2);
    const payload = JSON.stringify({action,row_number:number ?? null,detail:detail ?? null,event_id:id});
    for(let attempt=0;attempt<3;attempt++) {
      try {
        await request("/public-labels/activity", token, {method:"POST",headers:{"Content-Type":"application/json"},body:payload,keepalive:true});
        setActivityWarning(false); return;
      } catch(e) {
        if (e.status && e.status < 500 && e.status!==408 && e.status!==429) break;
        if(attempt<2) await new Promise(resolve=>setTimeout(resolve,500*(attempt+1)));
      }
    }
    setActivityWarning(true);
  };
  useEffect(() => {
    if (!batch || !token || !userName) return;
    const visitKey = token + ":" + userName;
    if (activeVisit.current !== visitKey) {
      activeVisit.current = visitKey;
      recordActivity("site_entered");
    }
    const leave = () => { recordActivity("site_left"); };
    const returnToPage = event => { if(event.persisted) recordActivity("site_entered"); };
    window.addEventListener("pagehide",leave);
    window.addEventListener("pageshow",returnToPage);
    return () => { window.removeEventListener("pagehide",leave); window.removeEventListener("pageshow",returnToPage); };
  },[Boolean(batch),token,userName]);
  const selectStatus = value => { if(value!==status){setStatus(value);recordActivity("filter_status",null,value);} };
  const selectCarrier = value => { if(value!==carrier){setCarrier(value);recordActivity("filter_courier",null,value);} };
  const updateSearch = value => {
    setSearch(value); clearTimeout(searchTimer.current);
    if(!value.trim()) { if(search.trim()) recordActivity("search_cleared"); return; }
    searchTimer.current = setTimeout(()=>recordActivity("search_used"),800);
  };
  useEffect(()=>()=>clearTimeout(searchTimer.current),[]);
  const closePreview = () => { if(preview) recordActivity("pdf_preview_closed",preview.number); setPreview(null); };
  const openPdf = async (row, download) => {
    if (download && downloadLock.current) return;
    recordActivity(download ? "pdf_download_requested" : "pdf_preview_requested",row.number);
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
        previewRecorded.current=null;setPreviewPage(1);setPreviewFit("label");setPreviewPages(1);setPreviewImage(null);setPreviewError("");setPreviewLoading(true);
        setPreview({ url, number: row.number });
      }
    } catch (e) {
      recordActivity(download ? "pdf_download_failed" : "pdf_preview_failed",row.number);
      if (download) showDownloadNotice({phase:"error",number:row.number,detail:e.message || "Please try again."});
      else fail(e);
    }
    finally { if (download) { downloadLock.current = false; setDownloadingRow(null); } }
  };
  useEffect(()=>{
    if(!preview?.url||!token)return;
    let active=true;const controller=new AbortController();
    setPreviewLoading(true);setPreviewImage(null);setPreviewError("");
    const render=async()=>{
      try{
        const path="/public-labels/slots/"+preview.number+"/preview?page="+previewPage+"&fit="+previewFit;
        const data=await (await request(path,token,{signal:controller.signal})).json();
        if(!active)return;
        if(!data.image||!data.pages)throw new Error("No preview image returned.");
        setPreviewImage("data:image/png;base64,"+data.image);setPreviewPages(data.pages);
        if(previewRecorded.current!==preview.url){previewRecorded.current=preview.url;recordActivity("pdf_previewed",preview.number);}
      }catch(error){if(active){setPreviewError("Preview could not be loaded. Use Open PDF or Download.");recordActivity("pdf_preview_failed",preview.number);}}
      finally{if(active)setPreviewLoading(false);}
    };render();return()=>{active=false;controller.abort();};
  },[preview?.url,previewPage,previewFit,token]);
  const rows = batch?.slots || [];
  const canMove = addressEdit && !busy && carrier === "All" && status === "All" && !search;
  const uploaded = rows.filter(row => row.uploaded).length;
  const customerCount = rows.filter(row => row.name || row.address).length;
  const assigned = rows.filter(row => row.courier).length;
  const availableCarriers = carriers.filter(name => rows.some(row => cleanCourier(row.courier) === name));
  useEffect(() => {
    if (carrier !== "All" && !availableCarriers.includes(carrier)) setCarrier("All");
  }, [carrier, rows]);
  const editField = (row, key, label, max, placeholder = "", disabled = false) => {
    if (!addressEdit || disabled) return <span className={"cl-readonly-field cl-field-"+key+(row[key]?"":" cl-field-empty")} title={row[key] || ""} aria-label={label+" "+numberText(row.number)}>{row[key] || (key==="notes"?"No note":"—")}</span>;
    return <input value={row[key] || ""} maxLength={max} placeholder={placeholder} aria-label={label+" "+numberText(row.number)} title={key === "notes" && row.notes ? row.notes : undefined} onChange={e => change(row.number,{[key]:e.target.value})} onFocus={e => {e.target.dataset.original=e.target.value;}} onBlur={e => {if(e.target.dataset.original!==e.target.value) save(row.number,key,e.target.value);}}/>;
  };
  const saveName = (event) => { event.preventDefault(); const value = nameDraft.trim(); if (!value) return; try { sessionStorage.setItem("hisbenew.labels.actor", value); } catch {} setUserName(value); };
  
  const fetchHistory = async (_before=null,options=historyOptions.current,silent=false) => {
    const run=++historyFetchId.current, pin=historyPin.current;
    setHistoryLoading(true);setHistoryLoadError("");
    const query = new URLSearchParams({limit:"500"});
    if(options.actor.trim()){query.set("actor",options.actor.trim());query.set("actor_exact","true");}
    if(options.category)query.set("category",options.category);
    if(options.row && /^\d+$/.test(options.row) && Number(options.row)>0)query.set("row_number",options.row);
    let cursor=null;const entries=[], seenCursors=new Set();
    try {
      do {
        if(cursor)query.set("before",String(cursor));else query.delete("before");
        const data=await (await request("/public-labels/history?"+query,token,{headers:{"X-Label-History-Pin":pin}})).json();
        if(run!==historyFetchId.current || historyPin.current!==pin)return false;
        entries.push(...(data.entries||[]));
        setHistory([...entries]);
        if(Array.isArray(data.people))setHistoryPeople(data.people);
        cursor=data.next_before||null;
        if(cursor){if(seenCursors.has(cursor))throw new Error("History pagination interrupted.");seenCursors.add(cursor);}
      }while(cursor);
      return true;
    }catch(e){
      if(run!==historyFetchId.current)return false;
      if(e.status===403){setPinError("Incorrect history PIN.");historyPin.current="";}
      else{setPinError("Unable to load history. Please try again.");setHistoryLoadError("Some activity could not be loaded. Refresh to load the complete history.");if(!silent)fail(e);}
      return false;
    }
    finally{if(run===historyFetchId.current)setHistoryLoading(false);}
  };
  const openHistory = () => {setPinDraft("");setPinError("");setPinOpen(true);};
  const unlockHistory = async event => {
    event.preventDefault(); setPinError(""); historyPin.current=pinDraft; setHistoryLoading(true);
    const unlocked=await fetchHistory(null,historyOptions.current,true);
    setHistoryLoading(false);
    if(!unlocked){historyPin.current="";return;}
    setPinDraft("");setPinOpen(false);setHistoryOpen(true);
    await recordActivity("history_opened");
    fetchHistory(null,historyOptions.current,true);
  };
  const closeHistory = () => {setHistoryOpen(false);historyFetchId.current++;setHistory([]);setHistoryLoadError("");setHistoryLoading(false);setHistoryPeople([]);setPeopleSearch("");historyPin.current="";recordActivity("history_closed");};
  const chooseHistoryPerson = person => {
    setHistoryFilter(person);setPeopleSearch("");
    if(peoplePicker.current)peoplePicker.current.open=false;
    historyOptions.current={actor:person,category:historyCategory,row:historyRow};
    fetchHistory(null,historyOptions.current);
  };
  const refreshHistoryPeople = async () => {
    if(!historyPin.current || document.visibilityState==="hidden")return;
    try {
      const data=await (await request("/public-labels/history/people",token,{headers:{"X-Label-History-Pin":historyPin.current}})).json();
      if(historyPin.current && Array.isArray(data.people))setHistoryPeople(data.people);
    } catch {}
  };
  const applyHistoryFilters = event => {
    event?.preventDefault();
    historyOptions.current={actor:historyFilter,category:historyCategory,row:historyRow};
    fetchHistory(null,historyOptions.current);
  };
  useEffect(()=>{
    if(!historyOpen)return;
    const key = e=>{if(e.key==="Escape"){if(peoplePicker.current?.open){peoplePicker.current.open=false;return;}closeHistory();}};
    const outside=e=>{if(peoplePicker.current?.open&&!peoplePicker.current.contains(e.target))peoplePicker.current.open=false;};
    window.addEventListener("keydown",key);document.addEventListener("pointerdown",outside);
    refreshHistoryPeople();
    const timer=window.setInterval(refreshHistoryPeople,8000);
    return ()=>{window.removeEventListener("keydown",key);document.removeEventListener("pointerdown",outside);window.clearInterval(timer);};
  },[historyOpen,token]);
  const addRow = async () => { setBusy(true); try { const added = await (await request("/public-labels/rows", token, {method:"POST"})).json(); const latest = await (await request("/public-labels/batch", token)).json(); setBatch(latest); notify("Row " + numberText(added.number) + " added."); } catch(e) { fail(e); } finally { setBusy(false); } };
  const visible = rows.filter(row =>
    (carrier === "All" || cleanCourier(row.courier) === carrier) &&
    (status === "All" || (status === "Uploaded" ? row.uploaded : !row.uploaded)) &&
    (!search || [numberText(row.number), ...columns.map(([key]) => row[key]), row.courier].some(v => String(v || "").toLowerCase().includes(search.toLowerCase())))
  );

  return <div className={"cl-page" + (batch ? " cl-future" : "") + (addressEdit?" cl-editing":" cl-viewing")}>
    <header className={"cl-header" + (batch ? " cl-command-bar" : "")}>
      {batch ? <div className="cl-command-identity">
        <a href="/labels" className="cl-command-logo" aria-label="Hisbenew shipping labels"><span className="cl-mark">H</span></a>
        <div className="cl-command-title"><span>Hisbenew / Shipment workspace</span><h1 title={batch.title==="Customer Shipping List By Proximity"?"Whip it up Engraving":batch.title}>{batch.title==="Customer Shipping List By Proximity"?"Whip it up Engraving":batch.title}</h1></div>
      </div> : <a href="/labels" className="cl-brand"><span className="cl-mark">H</span><span>Hisbenew <small>SHIPPING LABELS</small></span></a>}
      {batch && <div className="cl-command-metrics" aria-label="Shipping list statistics">
        <div className="cl-command-metric"><span>Recipients</span><strong>{customerCount}</strong></div>
        <div className="cl-command-metric cl-metric-ready"><span>Labels ready</span><strong>{uploaded}<small>/{rows.length}</small></strong><div className="cl-mini-track"><i style={{width:(rows.length ? uploaded / rows.length * 100 : 0) + "%"}}/></div></div>
        <div className="cl-command-metric cl-metric-missing"><span>Missing</span><strong>{Math.max(0, rows.length-uploaded)}</strong></div>
        <div className="cl-command-metric"><span>Couriers</span><strong>{assigned}</strong></div>
      </div>}
      <div className="cl-header-actions cl-command-controls">
        {batch && <>
          <button className={"cl-button cl-command-button" + (addressEdit ? " cl-command-active" : "")} aria-pressed={addressEdit} aria-label={addressEdit ? "Done editing details" : "Edit customer details"} title={addressEdit ? "Done editing details" : "Edit customer details"} onClick={() => {setEditingCourier(null);setAddressEdit(!addressEdit);recordActivity(addressEdit ? "edit_disabled" : "edit_enabled");}} disabled={busy}><span className="cl-control-symbol" aria-hidden="true">{addressEdit ? "✓" : "✎"}</span><span>{addressEdit ? "Done" : "Edit"}</span></button>
          <button className="cl-button cl-command-button" aria-label="History" title="History" onClick={openHistory}><span className="cl-control-symbol" aria-hidden="true">◷</span><span>History</span></button>
          <button className="cl-button cl-command-button cl-refresh-button" aria-label="Refresh list" title="Refresh list" onClick={refresh} disabled={busy}><span className="cl-control-symbol" aria-hidden="true">↻</span><span className="cl-control-label">Refresh</span></button>
        </>}
        {batch && <><button className="cl-button cl-primary cl-bulk-hero" disabled={busy} onClick={()=>bulkInput.current.click()}><span aria-hidden="true">↑</span> Bulk upload</button><span className="cl-current-actor" title={"Viewing as "+userName}>{initials(userName)}</span></>}
        {batch ? <details className="cl-action-menu"><summary className="cl-button cl-light" aria-label="More actions">•••</summary><div className="cl-action-menu-panel">{token && erpToken && <a className="cl-button cl-light" href="/labels?view=lists">Batch lists</a>}{batch && erpToken && !isPublic && <button className="cl-button cl-light" onClick={publish} disabled={busy}>Publish main link</button>}<button className="cl-button cl-light" onClick={() => copy()}>Copy link</button><button className="cl-button cl-light" disabled={busy} onClick={() => bulkInput.current.click()}>Bulk upload PDFs</button><input hidden ref={bulkInput} type="file" accept=".pdf,application/pdf" multiple onChange={uploadBulk}/></div></details> : token && erpToken && <a className="cl-button cl-light" href="/labels?view=lists">Batch lists</a>}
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
        <section className="cl-card cl-queue">
          <div className="cl-toolbar cl-unified-toolbar">
            <div className="cl-tabs" aria-label="Label status">{["All", "Uploaded", "Missing"].map(s => <button key={s} className={status===s ? "active" : ""} onClick={() => selectStatus(s)}>{s === "All" ? "All labels" : s}<span>{s === "All" ? rows.length : s === "Uploaded" ? uploaded : rows.length-uploaded}</span></button>)}</div>
          <div className="cl-filters cl-inline-filters"><span>Courier</span>{["All", ...availableCarriers].map(c => <button className={carrier===c ? "selected" : ""} key={c} onClick={() => selectCarrier(c)}>{c}</button>)}</div>
            {isMobile && <select className="cl-mobile-filter" aria-label="Filter by courier" value={carrier} onChange={e=>selectCarrier(e.target.value)}><option value="All">All couriers</option>{availableCarriers.map(c=><option key={c} value={c}>{c}</option>)}</select>}
            <div className="cl-search"><span className="cl-search-icon" aria-hidden="true">⌕</span><input placeholder="Search number, name, address..." aria-label="Search labels" value={search} onChange={e => updateSearch(e.target.value)}/>{search && <button className="cl-search-clear" type="button" aria-label="Clear search" onClick={()=>updateSearch("")}>×</button>}</div>
            <div className="cl-toolbar-progress"><div className="cl-queue-progress" title={uploaded+" labels ready"}><i style={{width:(rows.length?uploaded/rows.length*100:0)+"%"}}/></div><span className="cl-queue-percent">{rows.length?Math.round(uploaded/rows.length*100):0}% complete</span><button className="cl-button cl-light cl-quick-add" disabled={busy} onClick={addRow}>＋ Add row</button></div>
          </div>
          {isMobile ? <div className="cl-mobile-list" role="list" aria-label="Customer shipping list">{visible.map(row=>{
            const n=numberText(row.number), courier=cleanCourier(row.courier), expanded=activeMobileActions===row.number;
            const locality=[row.city_state,row.zip_code].filter(Boolean).join(" · ");
            const summary=[row.address,locality].filter(Boolean).join(" · ") || row.company || "No shipping address";
            const detailsId="cl-mobile-details-"+n;
            return <article key={row.number} role="listitem" className={"cl-mobile-record "+(row.uploaded?"cl-mobile-ready":"cl-mobile-missing")+(expanded?" cl-mobile-expanded":"")}>
              <div className="cl-mobile-row">
                <button type="button" className="cl-mobile-row-main" aria-expanded={expanded} aria-controls={detailsId} aria-label={(expanded?"Hide":"Show")+" details for label "+n} onClick={()=>setActiveMobileActions(expanded?null:row.number)}>
                  <span className="cl-mobile-row-number">{n}</span>
                  <span className="cl-mobile-recipient"><strong>{row.name||"Unnamed recipient"}</strong><span>{summary}</span></span>
                  {courier && <span className={"cl-carrier-thumb cl-mobile-carrier-thumb cl-carrier-"+courier.toLowerCase().replace(/[^a-z]/g,"")} title={courier} aria-label={courier}>{carrierLogo[courier]&&<img src={carrierLogo[courier]} alt="" onError={e=>{e.currentTarget.style.display="none";}}/>}<span>{courier==="Royal Mail"?"RM":courier.slice(0,2).toUpperCase()}</span></span>}
                  <span className="cl-mobile-chevron" aria-hidden="true">{expanded?"⌃":"⌄"}</span>
                </button>
                <div className="cl-mobile-row-actions">{row.uploaded?<><button type="button" className="cl-mob-action cl-mob-preview" aria-label={"Preview label "+n} title="Preview PDF" onClick={()=>openPdf(row,false)}>PDF</button><button type="button" className="cl-mob-action cl-mob-download" aria-label={"Download label "+n} title="Download PDF" disabled={downloadingRow!==null} aria-busy={downloadingRow===row.number} onClick={()=>openPdf(row,true)}>{downloadingRow===row.number?<span className="cl-spinner" aria-hidden="true"/>:"↓"}</button></>:<label className={"cl-mob-upload"+(busy?" cl-disabled":"")} title={"Upload label "+n}>↑ Upload<input type="file" hidden accept=".pdf,application/pdf" aria-label={"Upload label "+n} disabled={busy} onChange={e=>uploadSingle(row,e)}/></label>}</div>
              </div>
              {expanded && <div className="cl-mobile-details" id={detailsId}>
                <div className="cl-mob-detail-group"><span className="cl-mob-detail-label">Recipient</span><div className="cl-mob-edit-name">{editField(row,"name","Customer name",160,"Customer name")}{editField(row,"company","Company",240,"Company")}</div></div>
                <div className="cl-mob-detail-group"><span className="cl-mob-detail-label">Shipping address</span>{addressEdit?<div className="cl-mob-address-edit">{editField(row,"address","Street address",600,"Street address")}<div className="cl-mob-city-zip">{editField(row,"city_state","City & state",160,"City & state")}{editField(row,"zip_code","ZIP code",30,"ZIP")}</div></div>:<address className="cl-mob-address"><span>{row.address||"No street address"}</span>{locality&&<span>{locality}</span>}</address>}</div>
                <div className="cl-mob-detail-group"><span className="cl-mob-detail-label">Note</span>{addressEdit?<textarea rows={1} value={row.notes||""} maxLength={1000} placeholder="Add a note…" aria-label={"Note "+n} onChange={e=>change(row.number,{notes:e.target.value})} onFocus={e=>{e.target.dataset.original=e.target.value;}} onBlur={e=>{if(e.target.dataset.original!==e.target.value)save(row.number,"notes",e.target.value);}}/>:<span className="cl-mob-readonly-note">{row.notes||"No note"}</span>}</div>
                <div className="cl-mob-detail-meta"><div className="cl-mob-detail-group"><span className="cl-mob-detail-label">Courier</span>{addressEdit?<select value={courier} aria-label={"Courier "+n} onChange={e=>{change(row.number,{courier:e.target.value});save(row.number,"courier",e.target.value);}}><option value="">Select courier</option>{carriers.map(c=><option key={c}>{c}</option>)}</select>:<span className="cl-mob-readonly-courier">{courier||"Not selected"}</span>}</div><div className="cl-mob-detail-group"><span className="cl-mob-detail-label">Label PDF</span><div className="cl-mob-file-info"><span className={row.uploaded?"cl-mob-file-ready":"cl-mob-file-missing"}>{row.uploaded?(row.filename||n+".pdf"):"Missing PDF"}</span>{row.uploaded&&<label className={"cl-mob-replace"+(busy?" cl-disabled":"")}>Replace<input type="file" hidden accept=".pdf,application/pdf" aria-label={"Replace label "+n} disabled={busy} onChange={e=>uploadSingle(row,e)}/></label>}</div></div></div>

              </div>}
            </article>;
          })}{!visible.length&&<div className="cl-empty">No labels match these filters.</div>}</div>:<div className="cl-table-wrap">
            <table className="cl-table cl-grid"><thead>
              <tr><th>No.</th><th>Recipient</th><th>Shipping address</th><th>Note</th><th>Courier</th><th>Label PDF</th><th>Actions</th></tr>
            </thead>
              <tbody>{visible.map(row => <tr key={row.number} className={(row.uploaded ? "cl-row-ready" : "cl-row-missing") + (dragOver===row.number ? " cl-drop-target" : "")} onDragOver={e => {if(canMove && dragSource.current !== null){e.preventDefault();setDragOver(row.number);}}} onDrop={e => {e.preventDefault(); if(canMove && dragSource.current !== null) move(dragSource.current,row.number);}}>
                <td className="cl-row-number"><div className={"cl-row-controls " + (activeMobileActions===row.number ? "cl-mobile-actions-open" : "")}><span className="cl-number cl-desktop-number">{numberText(row.number)}</span><button type="button" className="cl-number cl-mobile-actions-toggle" aria-label={"Show actions for row " + numberText(row.number)} aria-expanded={activeMobileActions===row.number} onClick={() => setActiveMobileActions(activeMobileActions===row.number ? null : row.number)}>{numberText(row.number)}</button><div className="cl-reorder" hidden={!addressEdit}>
                  <button type="button" title="Drag to rearrange" aria-label={"Drag row " + numberText(row.number)} draggable={canMove} disabled={!canMove} onDragStart={e => {dragSource.current=row.number; e.dataTransfer.setData("text/plain",String(row.number)); e.dataTransfer.effectAllowed="move";}} onDragEnd={() => {dragSource.current=null;setDragOver(null);}}>&#8942;&#8942;</button>

                </div></div></td>
                <td className="cl-cell cl-recipient"><div className="cl-recipient-name">{editField(row,"name","Customer name",160,"Add customer")}</div>{editField(row,"company","Company",240,"Company")}</td>
                <td className="cl-cell cl-address"><div>{editField(row,"address","Street address",600,"Street address",!addressEdit)}</div><div className="cl-address-details">{editField(row,"city_state","City & state",160,"City & state",!addressEdit)}{editField(row,"zip_code","ZIP code",30,"ZIP",!addressEdit)}</div></td>
                <td className="cl-cell cl-note-cell">{editField(row,"notes","Note",1000,"Add note…")}</td>
                <td className="cl-cell"><div className="cl-courier-cell">{cleanCourier(row.courier) ? <span className={"cl-carrier-thumb cl-carrier-"+cleanCourier(row.courier).toLowerCase().replace(/[^a-z]/g,"")} title={cleanCourier(row.courier)}>{carrierLogo[cleanCourier(row.courier)] && <img src={carrierLogo[cleanCourier(row.courier)]} alt="" onError={e=>{e.currentTarget.style.display="none";}}/>}<span>{cleanCourier(row.courier) === "Royal Mail" ? "RM" : cleanCourier(row.courier).slice(0,2).toUpperCase()}</span></span> : <span className="cl-carrier-empty">—</span>}{addressEdit && editingCourier === row.number ? <select autoFocus value={cleanCourier(row.courier)} aria-label={"Courier "+numberText(row.number)} onChange={e => {change(row.number,{courier:e.target.value});save(row.number,"courier",e.target.value);setEditingCourier(null);}} onBlur={() => setEditingCourier(null)}><option value="">Select courier</option>{carriers.map(c => <option key={c}>{c}</option>)}</select> : <><strong>{cleanCourier(row.courier) || "Not selected"}</strong>{addressEdit&&<button type="button" className="cl-icon-edit" title="Change courier" aria-label="Edit courier" onClick={() => setEditingCourier(row.number)}>✎</button>}</>}</div></td>
                <td className="cl-file-cell"><div className={row.uploaded ? "cl-file cl-ready" : "cl-file"}>{row.uploaded ? "\u2713 " + row.filename : "No PDF"}</div><label className={"cl-upload " + (busy ? "cl-disabled" : "")}>{row.uploaded ? "Replace" : "+ Upload"}<input type="file" hidden accept=".pdf,application/pdf" disabled={busy} onChange={e => uploadSingle(row,e)}/></label></td>
                <td><div className="cl-actions"><button className="cl-button cl-light" disabled={!row.uploaded} onClick={() => openPdf(row,false)}>Preview</button><button className="cl-button cl-light cl-download-button" disabled={!row.uploaded || downloadingRow !== null} aria-busy={downloadingRow===row.number} onClick={() => openPdf(row,true)}>{downloadingRow===row.number ? <><span className="cl-spinner" aria-hidden="true"/> Downloading…</> : "↓ Download"}</button></div></td>
              </tr>)}</tbody>
            </table>
            {!visible.length && <div className="cl-empty">No labels match these filters.</div>}
          </div>}
          <div className="cl-footer cl-footer-inline"><span>Showing {visible.length} of {rows.length} entries</span><div className="cl-add-row"><button className="cl-button cl-primary" disabled={busy} onClick={addRow}>+ Add Row</button></div></div>
        </section>
      </> : <div className="cl-card cl-empty"><h2>Batch unavailable</h2><p>Ask Hisbenew for a valid customer link.</p><a className="cl-button cl-light" href="/labels?view=lists" onClick={forget}>Back to label workspace</a></div>}
    </main>
    {activityWarning && <div className="cl-activity-warning" role="status">Activity could not be recorded. Please check your connection.</div>}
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
    {pinOpen && <div className="cl-modal-backdrop" onClick={()=>{setPinOpen(false);setPinDraft("");}}><section className="cl-modal cl-name-modal cl-history-pin" role="dialog" aria-modal="true" aria-label="Unlock history" onClick={e=>e.stopPropagation()}><div className="cl-pin-icon" aria-hidden="true">◈</div><h2>Unlock history</h2><p>Enter the four-digit PIN to view activity.</p><form onSubmit={unlockHistory}><input autoFocus type="password" inputMode="numeric" autoComplete="off" aria-label="History PIN" placeholder="••••" value={pinDraft} maxLength={4} onChange={e=>setPinDraft(e.target.value.replace(/[^0-9]/g,""))}/>{pinError && <p role="alert" className="cl-pin-error">{pinError}</p>}<button type="submit" className="cl-button cl-primary" disabled={historyLoading||pinDraft.length!==4}>{historyLoading?"Checking…":"Unlock"}</button><button type="button" className="cl-button cl-light" onClick={()=>{setPinOpen(false);setPinDraft("");}}>Cancel</button></form></section></div>}
    {historyOpen && <div className="cl-modal-backdrop cl-history-backdrop" onClick={closeHistory}><section className="cl-modal cl-history-modal cl-activity-drawer" role="dialog" aria-modal="true" aria-label="History" onClick={e=>e.stopPropagation()}>
      <header className="cl-drawer-header"><div><h2>History</h2><p>Activity across the shared workspace</p></div><button className="cl-button cl-light" aria-label="Close history" onClick={closeHistory}>✕</button></header>
      <form className="cl-history-filter cl-activity-filters" onSubmit={applyHistoryFilters}>
        <details className="cl-people-picker" ref={peoplePicker} onToggle={e=>{if(!e.currentTarget.open)setPeopleSearch("");}}>
          <summary aria-label="Filter by person" title={historyFilter||"All people"}><span>{historyFilter||"All people ("+historyPeople.length+")"}</span><span aria-hidden="true">⌄</span></summary>
          <div className="cl-people-menu"><input type="search" aria-label="Search people" placeholder="Search person…" value={peopleSearch} onChange={e=>setPeopleSearch(e.target.value)} onKeyDown={e=>{if(e.key==="Enter")e.preventDefault();}}/>
            <div className="cl-people-menu-options"><button type="button" className={!historyFilter?"selected":""} onClick={()=>chooseHistoryPerson("")}>All people <small>{historyPeople.length}</small></button>
              {historyPeople.filter(person=>person.toLowerCase().includes(peopleSearch.trim().toLowerCase())).map(person=><button type="button" key={person} className={historyFilter.toLowerCase()===person.toLowerCase()?"selected":""} onClick={()=>chooseHistoryPerson(person)}><span className="cl-person-initials" aria-hidden="true">{initials(person)}</span><span>{person}</span>{historyFilter.toLowerCase()===person.toLowerCase()&&<span className="cl-person-check" aria-hidden="true">✓</span>}</button>)}
              {!historyPeople.length&&<p>No visitors recorded yet.</p>}{historyPeople.length>0&&!historyPeople.some(person=>person.toLowerCase().includes(peopleSearch.trim().toLowerCase()))&&<p>No matching people.</p>}
            </div>
          </div>
        </details>
        <select aria-label="Activity type" value={historyCategory} onChange={e=>setHistoryCategory(e.target.value)}><option value="">All actions</option><option value="visits">Visits</option><option value="pdf">PDF activity</option><option value="changes">Edits & rows</option><option value="uploads">Uploads</option><option value="navigation">Navigation</option></select>
        <input aria-label="Label number" placeholder="Label no." inputMode="numeric" value={historyRow} onChange={e=>setHistoryRow(e.target.value.replace(/[^0-9]/g,""))}/>
        <button className="cl-button cl-primary" type="submit">Filter</button>
      </form>
      <div className="cl-history-summary"><span>{historyLoading?"Loading complete history…":history.length+" events · Newest first"}</span><button className="cl-button cl-light" disabled={historyLoading} onClick={()=>fetchHistory()}>↻ Refresh</button></div>
      <div className="cl-history-list cl-activity-timeline">{historyLoadError&&<p role="alert" className="cl-message cl-error">{historyLoadError}</p>}{historyLoading&&!history.length ? <p>Loading history…</p> : history.length ? history.map((item,i)=>{
        const previous=history[i-1],day=new Date(item.created).toLocaleDateString(undefined,{weekday:"short",day:"numeric",month:"short",year:"numeric"}),kind=activityKind(item.action);
        return <div className="cl-activity-event" key={item.id??i}>{(!previous || new Date(previous.created).toLocaleDateString()!==new Date(item.created).toLocaleDateString()) && <div className="cl-activity-date">{day}</div>}<article><div className={"cl-event-icon cl-event-"+kind} aria-hidden="true">{activityIcon[kind]}</div><div className="cl-event-main"><div className="cl-event-top"><strong>{item.actor}</strong><time dateTime={item.created}>{new Date(item.created).toLocaleTimeString(undefined,{hour:"2-digit",minute:"2-digit",second:"2-digit"})}</time></div><div className="cl-event-action">{activityLabels[item.action]||item.action.replaceAll("_"," ")}{item.row_number ? <span className="cl-event-row">Label {numberText(item.row_number)}</span> : null}</div>{item.field && item.field!=="pdf" && <small>{item.field.replaceAll("_"," ")}</small>}{(item.old_value != null || item.new_value != null) && <small className="cl-event-detail">{item.old_value!=null ? (item.old_value||"—")+" → " : ""}{item.new_value||"—"}</small>}</div></article></div>;
      }):<p>No matching activity recorded.</p>}</div>
    </section></div>}
    {preview && <div className="cl-modal-backdrop cl-render-backdrop" onClick={closePreview}><section className="cl-modal cl-render-modal" role="dialog" aria-modal="true" aria-label="PDF label preview" onClick={e=>e.stopPropagation()}>
      <header className="cl-pdf-toolbar cl-render-toolbar"><h2>Label {numberText(preview.number)} <span>PDF preview</span></h2><a className="cl-button cl-light cl-pdf-open" href={preview.url} target="_blank" rel="noopener noreferrer" onClick={()=>recordActivity("pdf_opened",preview.number)}>Open PDF ↗</a><a className="cl-button cl-light" href={preview.url} download={"Label-"+numberText(preview.number)+".pdf"} onClick={()=>{recordActivity("pdf_download_requested",preview.number);showDownloadNotice({phase:"success",number:preview.number},6000);recordActivity("pdf_downloaded",preview.number);}}>↓ Download</a><button className="cl-button cl-light" onClick={closePreview}>Close</button></header>
      <div className="cl-preview-controls"><div className="cl-preview-fit" aria-label="Preview fit mode"><button type="button" className={previewFit==="label"?"active":""} aria-pressed={previewFit==="label"} onClick={()=>setPreviewFit("label")}>Fit label</button><button type="button" className={previewFit==="page"?"active":""} aria-pressed={previewFit==="page"} onClick={()=>setPreviewFit("page")}>Full page</button></div>{previewPages>1&&<div className="cl-preview-pages"><button className="cl-button cl-light" aria-label="Previous PDF page" disabled={previewPage<=1||previewLoading} onClick={()=>setPreviewPage(p=>p-1)}>‹</button><span>{previewPage} of {previewPages}</span><button className="cl-button cl-light" aria-label="Next PDF page" disabled={previewPage>=previewPages||previewLoading} onClick={()=>setPreviewPage(p=>p+1)}>›</button></div>}</div>
      <div className="cl-render-stage">{previewLoading?<div className="cl-render-status" role="status"><span className="cl-spinner" aria-hidden="true"/> Preparing label preview…</div>:previewError?<div className="cl-render-status cl-render-error" role="alert">{previewError}</div>:previewImage?<img className="cl-render-image" src={previewImage} alt={"Full preview of label "+numberText(preview.number)+", page "+previewPage}/>:null}</div>
    </section></div>}

  </div>;
}
