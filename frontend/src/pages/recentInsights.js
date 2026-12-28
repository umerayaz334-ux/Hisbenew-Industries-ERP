import api from "../api/api";
import { parseUtcLocal } from "../utils/dateUtils";

// Older servers expose activity per session. Read a bounded sample without marking chats read.
export async function recentInsights(days, signal, cache) {
  const now = Date.now(), start = now - days * 86400000;
  const step = days === 1 ? 3600000 : 86400000;
  const series = Array.from({length: days === 1 ? 24 : days}, (_, i) => ({
    start: new Date(start + i * step).toISOString(), places: []
  }));
  const response = await api.get("/visitor-chat/sessions", {params:{limit:500},signal});
  const candidates = (response.data.sessions || response.data)
    .filter(s => s.page_view_count && parseUtcLocal(s.last_seen_at)?.getTime() >= start)
    .sort((a,b) => parseUtcLocal(b.last_seen_at)-parseUtcLocal(a.last_seen_at));
  const recent = candidates.slice(0,40);
  const pages = [], places = [], sources = [], times = [];
  const rank = (list,n=5) => {
    const counts = new Map();
    for (const key of list) counts.set(key,(counts.get(key)||0)+1);
    return [...counts].sort((a,b)=>b[1]-a[1]).slice(0,n);
  };
  let index=0, failures=0;
  async function worker() {
    while (index < recent.length && !signal.aborted) {
      const s=recent[index++];
      const place = [s.city,s.country].filter(Boolean).join(", ") || "Unknown";
      let views=cache.get(s.session_id);
      if (!views || views.seen !== s.last_seen_at) {
        try {
          const {data} = await api.get("/visitor-chat/sessions/"+encodeURIComponent(s.session_id),{signal});
          views = {seen:s.last_seen_at, rows:data.activities.filter(a=>a.event_type==="page_view").map(a=>({
            at:parseUtcLocal(a.created_at)?.getTime(), path:(a.page_path||"/").split(/[?#]/)[0],
            source:a.details?.source || a.page_title?.split(" · via ")[1] || "Unknown",
            seconds:a.details?.seconds
          }))};
          cache.set(s.session_id,views);
        } catch (error) {
          if (signal.aborted || [401,403,429].includes(error.response?.status)) throw error;
          failures++;
          continue;
        }
      }
      const buckets = new Set();
      let last=null, elapsed=null;
      for (const view of views.rows.filter(v=>v.at>=start && v.at<=now).sort((a,b)=>a.at-b.at)) {
        if (last===null || view.at-last>=1800000) {
          if (elapsed!==null) times.push(elapsed);
          elapsed=null;
          sources.push(view.source);
        }
        last=view.at;
        pages.push(view.path);
        if (Number.isFinite(view.seconds)) elapsed=(elapsed||0)+view.seconds;
        buckets.add(Math.min(series.length-1,Math.floor((view.at-start)/step)));
      }
      if (elapsed!==null) times.push(elapsed);
      if (buckets.size) places.push(place);
      for (const i of buckets) series[i].places.push(place);
    }
  }
  await Promise.all([worker(),worker()]);
  if (failures && failures===recent.length) throw Error("Unable to load activity");
  return {
    sample:true,failures, visitors:places.length, visits:sources.length, views:pages.length,
    seconds:times.length?Math.round(times.reduce((a,b)=>a+b,0)/times.length):null,
    locations:rank(places), pages:rank(pages), sources:rank(sources),
    series:series.map(b=>({start:b.start,count:b.places.length,locations:rank(b.places,3)}))
  };
}
