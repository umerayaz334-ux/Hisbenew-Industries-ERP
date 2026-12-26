import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import api from "../api/api";
import { parseUtcLocal, formatUtcLocal } from "../utils/dateUtils";
import "./WebsiteVisitors.css";

const flags = import.meta.glob("../../node_modules/flag-icons/flags/4x3/*.svg", {
  query: "?url&no-inline", import: "default", eager: true
});
function CountryFlag({ visitor }) {
  const code = String(visitor.country_code || visitor.country || "").toLowerCase();
  const flag = flags["../../node_modules/flag-icons/flags/4x3/" + code + ".svg"];
  if (!flag || !/^[a-z]{2}$/.test(code)) return null;
  return <img className="vi-flag" alt={visitor.country || code} title={visitor.country || code}
    src={flag} width="18" height="13" loading="lazy" />;
}
function locationText(visitor) {
  return [...new Set([visitor.city, visitor.region, visitor.country].filter(Boolean))].join(", ");
}

const eventLabels = {
  page_view: "Page view",
  add_to_cart: "Added to cart",
  chat_message: "Visitor message",
  agent_reply: "Agent reply",
};

const sessionDisplayName = s => {
  const name = s.visitor_name?.trim();
  return (name && name.toLowerCase() !== "website visitor" && name.toLowerCase() !== "visitor" ? name : s.visitor_contact) || "Visitor #" + s.session_id.slice(-4);
};
function stamp(value) {
  const date = parseUtcLocal(value);
  if (!date) return "";
  return date.toDateString() === new Date().toDateString()
    ? date.toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"})
    : date.toLocaleDateString([], {month:"short",day:"numeric"});
}
function duration(seconds) {
  const h = Math.floor(seconds / 3600), m = Math.floor(seconds / 60) % 60;
  return (h ? h + "h " : "") + (m ? m + "m " : "") + seconds % 60 + "s";
}
function pageLabel(path) {
  const value = cleanPath(path).split(/[?#]/)[0];
  if (/^\/product\/\d+$/.test(value)) return "Product #" + value.split("/").pop();
  return value.replace(/^\//, "").replaceAll("-", " ").replaceAll("/", " / ").replace(/^./, letter => letter.toUpperCase());
}

function PageTags({ visitor }) {
  const [expired, setExpired] = useState(false);
  const remaining = visitor.movingUntil || 0;
  useEffect(() => {
    setExpired(false);
    if (!remaining) return;
    const timer = setTimeout(() => setExpired(true), Math.max(0, remaining - Date.now()));
    return () => clearTimeout(timer);
  }, [remaining]);
  if (!visitor.is_active || !visitor.page_path) return null;
  const moving = visitor.previous_page && !expired && remaining > Date.now();
  return <div className="vi-tags">
    {moving && <><em title={visitor.previous_page}>{pageLabel(visitor.previous_page)}</em><small aria-hidden="true">→</small></>}
    <em key={visitor.page_path} className={moving ? "vi-moving" : ""} title={visitor.page_path}>{pageLabel(visitor.page_path)}</em>
  </div>;
}

function Avatar({session}) {
  const label = sessionDisplayName(session);
  return <i aria-hidden="true" className={session.is_active ? "vi-online" : ""}>{label.startsWith("Visitor #") ? label.slice(-2) : label.slice(0,1).toUpperCase()}</i>;
}

const shortSessionId = (sessionId = "") => {
  const value = String(sessionId || "");
  if (value.length <= 12) return value || "visitor";
  return `${value.slice(0, 6)}...${value.slice(-4)}`;
};

const cleanPath = (path) => {
  const value = String(path || "").trim();
  if (!value) return "Website";
  return value === "/" ? "Home" : value;
};

function WebsiteVisitors() {
  const [sessions, setSessions] = useState([]);
  const [selectedSessionId, setSelectedSessionId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [query, setQuery] = useState("");
  const [drafts, setDrafts] = useState({});
  const [filter, setFilter] = useState("Live");
  const [live, setLive] = useState({ count: null, visitors: [] });
  const viewingLive = filter === "Live";
  const draft = drafts[selectedSessionId] || "";
  const setDraft = value => setDrafts(previous => ({ ...previous, [selectedSessionId]: value }));
  const currentSession = useRef(null);
  currentSession.current = selectedSessionId;
  const visibleSessions = viewingLive ? live.visitors.filter(item =>
    [item.ip_address, item.page_path, item.visitor_contact, item.visitor_name, item.country, item.region, item.city, item.country_code].some(value =>
      String(value || "").toLowerCase().includes(query.trim().toLowerCase()))
  ) : sessions.filter(item =>
    filter === "All" || item.unread_count > 0 || (filter === "Chats" && (item.last_message_at || item.last_message_preview))
  );
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [threadError, setThreadError] = useState("");
  const detailRequest = useRef(0);
  const listRequest = useRef(0);
  const messagesEndRef = useRef(null);

  const selectedSession = useMemo(
    () => live.visitors.find(item => item.session_id === selectedSessionId) || sessions.find((item) => item.session_id === selectedSessionId) || (detail?.session?.session_id === selectedSessionId ? detail.session : null),
    [detail, selectedSessionId, sessions, live]
  );

  const loadSessions = useCallback(async ({ keepSelection = true } = {}) => {
    const ticket = ++listRequest.current;
    setLoadingSessions(true);
    try {
      const response = await api.get("/visitor-chat/sessions", {
        params: { q: query.trim() || undefined, limit: 160, include_live: true },
      });
      if (ticket !== listRequest.current) return;
      const nextSessions = Array.isArray(response.data) ? response.data : response.data.sessions;
      const currentLive = response.data.live || {
        visitors: nextSessions.filter(item => item.is_active),
        count: nextSessions.filter(item => item.is_active).length
      };
      const now = Date.now();
      const visitors = currentLive.visitors.map(item => ({
        ...item, movingUntil: item.previous_page ? now + Math.max(0, 20000 - item.page_age_ms) : 0
      }));
      const byId = new Map(visitors.map(item => [item.id, item]));
      setLive({ ...currentLive, visitors });
      setSessions(nextSessions.map(item => byId.get(item.id) || item));
      setSelectedSessionId((current) => {
        if (keepSelection && current && [...currentLive.visitors, ...nextSessions].some((item) => item.session_id === current)) {
          return current;
        }
        return null;
      });
      setError("");
    } catch (loadError) {
      console.error("Website visitor sessions loading error:", loadError);
      setError(loadError.response?.data?.detail || "Unable to load website visitors.");
    } finally {
      setLoadingSessions(false);
    }
  }, [query]);

  const loadDetail = useCallback(async (sessionId, { quiet = false } = {}) => {
    if (!sessionId) {
      setDetail(null);
      return;
    }
    if (currentSession.current !== sessionId) return;
    const ticket = ++detailRequest.current;
    const current = () => ticket === detailRequest.current && currentSession.current === sessionId;
    if (!quiet) setLoadingDetail(true);
    const path = "/visitor-chat/sessions/" + encodeURIComponent(sessionId);
    let loaded = false;
    try {
      const { data } = await api.get(path);
      if (!current()) return;
      if (data?.session?.session_id !== sessionId || !Array.isArray(data.messages)) throw new Error("Incomplete conversation");
      setDetail(data);
      loaded = true;
      setThreadError("");
      const last = data.messages.filter(m => m.from_visitor).at(-1);
      if (!document.hidden && last && (data.session.unread_count > 0 || !last.read_at)) {
        const result = await api.patch(path + "/read?through_id=" + last.id);
        const count = Number(result.data?.unread_count || 0);
        ++listRequest.current;
        setLive(prev => ({...prev, visitors: prev.visitors.map(row => row.session_id === sessionId ? {...row, unread_count: count} : row)}));
        setSessions(rows => rows.map(row => row.session_id === sessionId ? {...row, unread_count: count} : row));
        window.dispatchEvent(new Event("erp:visitor-badge"));
      }
    } catch {
      if (current()) setThreadError(loaded ? "Could not mark messages as read." : "Could not load the conversation.");
    } finally {
      if (current()) setLoadingDetail(false);
    }
  }, []);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => loadSessions({ keepSelection: true }), 180);
    return () => window.clearTimeout(timeoutId);
  }, [loadSessions]);

  useEffect(() => {
    if (selectedSessionId) loadDetail(selectedSessionId);
    const refresh = () => {
      if (document.hidden) return;
      if (selectedSessionId) loadDetail(selectedSessionId, { quiet: true });
      loadSessions({ keepSelection: true });
    };
    // Coalesce bursts without delaying the first change until the next poll.
    let pending = null;
    const onVisitorUpdate = () => {
      if (pending || document.hidden) return;
      pending = window.setTimeout(() => {
        pending = null;
        refresh();
      }, 120);
    };
    window.addEventListener("erp:visitor-update", onVisitorUpdate);
    const intervalId = window.setInterval(refresh, 6000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearTimeout(pending);
      window.removeEventListener("erp:visitor-update", onVisitorUpdate);
      document.removeEventListener("visibilitychange", refresh);
      window.clearInterval(intervalId);
    };
  }, [loadDetail, loadSessions, selectedSessionId]);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      const pane = messagesEndRef.current?.parentElement;
      if (pane) pane.scrollTop = pane.scrollHeight;
    }, 0);
    return () => window.clearTimeout(timeoutId);
  }, [detail?.messages?.length, selectedSessionId]);

  const sendReply = async (event) => {
    event.preventDefault();
    const body = draft.trim();
    if (!body || !detail || !selectedSessionId || sending) return;
    setSending(true);
    setError("");
    try {
      await api.post(`/visitor-chat/sessions/${encodeURIComponent(selectedSessionId)}/messages`, { body });
      setDraft("");
      await loadDetail(selectedSessionId, { quiet: true });
      await loadSessions({ keepSelection: true });
    } catch (sendError) {
      console.error("Website visitor reply error:", sendError);
      setError(sendError.response?.data?.detail || "Reply could not be sent.");
    } finally {
      setSending(false);
    }
  };

  const messages = Array.isArray(detail?.messages) ? detail.messages : [];
  const activities = Array.isArray(detail?.activities) ? detail.activities : [];

  const pages = activities.filter(item => item.event_type === "page_view");
  const timed = pages.filter(item => Number.isFinite(item.details?.seconds));
  const totalTime = timed.reduce((total, item) => total + item.details.seconds, 0);
  const [showInfo, setShowInfo] = useState(false);
  useEffect(() => { if (!selectedSessionId) setShowInfo(false); }, [selectedSessionId]);
  const openThread = id => {
    if (selectedSessionId === id) return;
    currentSession.current = id;
    setDetail(null);
    setShowInfo(Boolean(id && viewingLive));
    setThreadError("");
    setSelectedSessionId(id);
  };
  const unread = sessions.filter(s => s.unread_count > 0).length;
  return (
    <div className="vi">
      <header className="vi-title">
        <h1>Visitor inbox</h1>
        <button className="vi-presence" onClick={() => { setFilter("Live"); setQuery(""); openThread(null); }}>
          {live.count ?? "…"} online
        </button>
      </header>
      {error && <div role="alert">{error}</div>}
      <section className={'vi-shell' + (selectedSession ? ' has-thread' : '')}>
        <div className="vi-list">
          <div className="vi-tools">
            <label>
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>
              <input type="search" aria-label="Search visitors" placeholder={viewingLive ? "Find IP, visitor or page" : "Search visitors"} value={query} onChange={e => setQuery(e.target.value)} />
            </label>
            {['Live','Chats','Unread','All'].map(tab => <button key={tab} aria-pressed={filter === tab} onClick={() => setFilter(tab)}>{tab}{tab === 'Unread' && <b>{unread}</b>}</button>)}
          </div>
          <div className="vi-scroll vi-results">
            {!visibleSessions.length && <p className="vi-empty">{loadingSessions && !sessions.length ? 'Loading visitors…' : viewingLive && live.count === 0 ? 'No visitors online right now' : filter === 'Unread' ? 'No unread conversations' : 'No matching visitors'}</p>}
            {visibleSessions.map(s => {
              const date = viewingLive ? s.last_seen_at : s.last_message_at || s.last_seen_at || s.created_at;
              return <button className="vi-row" key={s.session_id} aria-pressed={s.session_id === selectedSessionId} onClick={() => openThread(s.session_id)}>
                <Avatar session={s}/>
                <strong title={viewingLive ? [s.ip_address, locationText(s)].filter(Boolean).join(" · ") : sessionDisplayName(s)}>{viewingLive && <CountryFlag visitor={s}/>}{viewingLive ? s.ip_address || "IP unavailable" : sessionDisplayName(s)}</strong>
                <time title={formatUtcLocal(date)}>{stamp(date)}</time>
                <span title={viewingLive ? s.page_path : s.last_message_preview}>{viewingLive ? [s.visitor_contact, locationText(s)].filter(Boolean).join(" · ") || "Browsing" : s.last_message_preview || s.last_product_name || cleanPath(s.page_path)}</span>
                {s.unread_count > 0 && <b>{s.unread_count}</b>}
                <PageTags visitor={s}/>
              </button>;
            })}
          </div>
          <small className="vi-credit">Approximate locations · <a href="https://db-ip.com/" target="_blank" rel="noopener noreferrer">IP Geolocation by DB-IP</a></small>
        </div>
        {!selectedSession ? <div className="vi-placeholder">
          <svg width="52" height="52" viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M5 9h38v25H21L10 42v-8H5zM14 18h20M14 25h13"/></svg>
          <h2>{viewingLive ? "Live visitors" : unread ? unread + ' unread ' + (unread === 1 ? 'conversation' : 'conversations') : 'Visitor conversations'}</h2>
          <p>{viewingLive ? "Select an IP to see the visitor’s journey." : "Select a visitor to read and reply."}</p>
          {viewingLive && <small>Seen within 45 seconds · Updates automatically</small>}
          {unread > 0 && <button onClick={() => openThread(sessions.find(s => s.unread_count > 0).session_id)}>Open next unread →</button>}
        </div> : <div className="vi-thread">
          <div className="vi-contact">
            <button className="vi-back" aria-label="Back to visitors" onClick={() => openThread(null)}>←</button>
            <Avatar session={selectedSession}/>
            <div><h2 title={sessionDisplayName(selectedSession)}>{sessionDisplayName(selectedSession)}</h2>
              <small>{selectedSession.is_active ? 'Active now' : 'Offline'} · {cleanPath(selectedSession.page_path)}{timed.length > 0 && " · " + duration(totalTime) + " viewed"}</small>
            </div>
            <button aria-expanded={showInfo} onClick={() => setShowInfo(!showInfo)}>{showInfo ? 'Close ×' : 'Journey'}</button>
          </div>
          {threadError && <div className="vi-retry" role="alert">{threadError} <button onClick={() => loadDetail(selectedSessionId)}>Retry</button></div>}
          <div className="vi-log vi-scroll" role="log" aria-label="Conversation">
            {!threadError && !messages.length && <p className="vi-empty">{loadingDetail ? 'Loading messages…' : 'No messages yet'}</p>}
            {messages.map((m, index) => {
              const date = parseUtcLocal(m.created_at);
              const previous = parseUtcLocal(messages[index - 1]?.created_at);
              const newDay = date && date.toDateString() !== previous?.toDateString();
              return (
                <Fragment key={m.id}>
                  {newDay && (
                    <time className="vi-stamp" dateTime={date.toISOString()} title={formatUtcLocal(m.created_at)}>
                      {date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}
                    </time>
                  )}
                  <article className={m.from_visitor ? "incoming" : "outgoing"} aria-label={m.from_visitor ? "Received" : "Sent"}>
                    <p>{m.body}{date && (
                      <time className="vi-clock" dateTime={date.toISOString()} title={formatUtcLocal(m.created_at)}>
                        {date.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}
                      </time>
                    )}</p>
                  </article>
                </Fragment>
              );
            })}
            <div ref={messagesEndRef}/>
          </div>
          <form onSubmit={sendReply}>
            <textarea rows={2} disabled={sending} value={draft} aria-label="Reply" placeholder="Write a reply…  Shift+Enter for a new line" onChange={e => setDraft(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.form.requestSubmit(); } }}/>
            <button disabled={!draft.trim() || sending || !detail} title="Enter to send · Shift+Enter for a new line">{sending ? 'Sending…' : 'Send ↑'}</button>
          </form>
          {showInfo && <div className="vi-info vi-scroll" onKeyDown={e => { if (e.key === 'Escape') setShowInfo(false); }}>
            <h3>Visitor journey</h3>
            <p>{timed.length ? duration(totalTime) + " visible across recorded pages" : "No page timing recorded"}</p>
            <small>Last seen {formatUtcLocal(selectedSession.last_seen_at)}</small>
            <ol className="vi-timeline">
              {pages.map(page => <li key={page.id}>
                <strong>{cleanPath(page.page_path)}</strong>
                <small>{formatUtcLocal(page.created_at)}{Number.isFinite(page.details?.seconds) && " · " + duration(page.details.seconds)}</small>
              </li>)}
            </ol>
            <h3>Visitor details</h3>
            <small><a href="https://db-ip.com/" target="_blank" rel="noopener noreferrer">IP Geolocation by DB-IP</a></small>
            <dl>
              <div><dt>Contact</dt><dd>{selectedSession.visitor_contact || shortSessionId(selectedSession.session_id)}</dd></div>
                  <div><dt>IP</dt><dd>{selectedSession.ip_address || "Unknown"}</dd></div>
                  <div><dt>IP location</dt><dd><CountryFlag visitor={selectedSession}/>{locationText(selectedSession) || "Unknown"} <small>(estimated)</small></dd></div>
                  <div><dt>Current page</dt><dd>{cleanPath(selectedSession.page_path)}</dd></div>
                  <div><dt>Last product</dt><dd>{selectedSession.last_product_name || "None"}</dd></div>
                  <div><dt>Cart</dt><dd>{Number(selectedSession.cart_item_count || 0)} items</dd></div>
                  <div><dt>Visits</dt><dd>{Number(selectedSession.page_view_count || 0)} pages</dd></div>

            </dl>
            <h3>Other activity · {activities.length - pages.length}</h3>
                    {loadingDetail && activities.length === 0 ? (
                      <div className="website-visitors-empty">Loading activity...</div>
                    ) : activities.length === pages.length ? (
                      <div className="website-visitors-empty">No activity recorded.</div>
                    ) : (
                      activities.filter(item => item.event_type !== "page_view").map((activity) => (
                        <article className={`website-visitor-activity is-${activity.event_type || "event"}`} key={activity.id}>
                          <span />
                          <div>
                            <strong>{eventLabels[activity.event_type] || activity.event_type || "Activity"}</strong>
                            <p>{activity.product_name || activity.page_title || cleanPath(activity.page_path)}</p>
                            <small>
                              {formatUtcLocal(activity.created_at)}
                              {Number(activity.cart_item_count || 0) > 0 ? ` - cart ${activity.cart_item_count}` : ""}
                            </small>
                          </div>
                        </article>
                      ))
                    )}
          </div>}
        </div>}
      </section>
    </div>
  );
}

export default WebsiteVisitors;
