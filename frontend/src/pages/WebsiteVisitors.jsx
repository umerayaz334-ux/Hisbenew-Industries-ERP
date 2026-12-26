import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import api from "../api/api";
import { parseUtcLocal, formatUtcLocal } from "../utils/dateUtils";
import "./WebsiteVisitors.css";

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
  const [filter, setFilter] = useState("Chats");
  const draft = drafts[selectedSessionId] || "";
  const setDraft = value => setDrafts(previous => ({ ...previous, [selectedSessionId]: value }));
  const currentSession = useRef(null);
  currentSession.current = selectedSessionId;
  const visibleSessions = sessions.filter(item =>
    filter === "All visitors" || item.unread_count > 0 || (filter === "Chats" && (item.last_message_at || item.last_message_preview))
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
    () => sessions.find((item) => item.session_id === selectedSessionId) || (detail?.session?.session_id === selectedSessionId ? detail.session : null),
    [detail, selectedSessionId, sessions]
  );

  const totals = useMemo(() => {
    return sessions.reduce(
      (summary, session) => ({
        active: summary.active + (session.is_active ? 1 : 0),
        unread: summary.unread + Number(session.unread_count || 0),
        carts: summary.carts + Number(session.add_to_cart_count || 0),
      }),
      { active: 0, unread: 0, carts: 0 }
    );
  }, [sessions]);

  const loadSessions = useCallback(async ({ keepSelection = true } = {}) => {
    const ticket = ++listRequest.current;
    setLoadingSessions(true);
    try {
      const response = await api.get("/visitor-chat/sessions", {
        params: { q: query.trim() || undefined, limit: 160 },
      });
      if (ticket !== listRequest.current) return;
      const nextSessions = Array.isArray(response.data) ? response.data : [];
      setSessions(nextSessions);
      setSelectedSessionId((current) => {
        if (keepSelection && current && nextSessions.some((item) => item.session_id === current)) {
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
        setSessions(rows => rows.map(row => row.session_id === sessionId ? {...row, unread_count: count} : row));
        window.dispatchEvent(new Event("erp:refresh-sidebar-counts"));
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
    const intervalId = window.setInterval(refresh, 8000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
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
    setShowInfo(false);
    setThreadError("");
    setSelectedSessionId(id);
  };
  const unread = sessions.filter(s => s.unread_count > 0).length;
  return (
    <div className="vi">
      <header className="vi-title">
        <h1>Visitor inbox</h1>
        <span>{sessions.length} visitors</span>
        <span>{totals.active} active</span>
        <span>{totals.carts} cart additions</span>
      </header>
      {error && <div role="alert">{error}</div>}
      <section className={'vi-shell' + (selectedSession ? ' has-thread' : '')}>
        <div className="vi-list">
          <div className="vi-tools">
            <label>
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>
              <input type="search" aria-label="Search visitors" placeholder="Search visitors" value={query} onChange={e => setQuery(e.target.value)} />
            </label>
            {['Chats','Unread','All visitors'].map(tab => <button key={tab} aria-pressed={filter === tab} onClick={() => setFilter(tab)}>{tab}{tab === 'Unread' && <b>{unread}</b>}</button>)}
          </div>
          <div className="vi-scroll">
            {!visibleSessions.length && <p className="vi-empty">{loadingSessions && !sessions.length ? 'Loading visitors…' : filter === 'Unread' ? 'No unread conversations' : 'No matching visitors'}</p>}
            {visibleSessions.map(s => {
              const date = s.last_message_at || s.last_seen_at || s.created_at;
              return <button className="vi-row" key={s.session_id} aria-pressed={s.session_id === selectedSessionId} onClick={() => openThread(s.session_id)}>
                <Avatar session={s}/>
                <strong title={sessionDisplayName(s)}>{sessionDisplayName(s)}</strong>
                <time title={formatUtcLocal(date)}>{stamp(date)}</time>
                <span title={s.last_message_preview}>{s.last_message_preview || s.last_product_name || cleanPath(s.page_path)}</span>
                {s.unread_count > 0 && <b>{s.unread_count}</b>}
              </button>;
            })}
          </div>
        </div>
        {!selectedSession ? <div className="vi-placeholder">
          <svg width="52" height="52" viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M5 9h38v25H21L10 42v-8H5zM14 18h20M14 25h13"/></svg>
          <h2>{unread ? unread + ' unread ' + (unread === 1 ? 'conversation' : 'conversations') : 'Visitor conversations'}</h2>
          <p>Select a visitor to read and reply.</p>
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
            <dl>
              <div><dt>Contact</dt><dd>{selectedSession.visitor_contact || shortSessionId(selectedSession.session_id)}</dd></div>
                  <div><dt>IP</dt><dd>{selectedSession.ip_address || "Unknown"}</dd></div>
                  <div><dt>Country</dt><dd>{selectedSession.country || selectedSession.city || "Unknown"}</dd></div>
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
