"""Aggregate page views separately from inbox polling, without returning contact data."""
from collections import Counter
from datetime import timedelta
import json

from ..models import WebsiteVisitorActivity as Activity, WebsiteVisitorSession as Session

SOURCES = {"Google", "Bing", "Facebook", "Instagram", "LinkedIn", "YouTube", "Pinterest",
           "TikTok", "WhatsApp", "DuckDuckGo", "Email", "Direct / unavailable",
           "Other campaign", "Other referral"}


def source_label(value):
    return value if isinstance(value, str) and value in SOURCES else "Unknown"


def visitor_insights(db, tenant_id, days, now, locate):
    start = now - timedelta(days=days)
    query = db.query(Activity.visitor_session_id, Activity.created_at, Activity.page_path,
                     Activity.details, Session.ip_address, Session.country, Session.city).join(
        Session, (Activity.visitor_session_id == Session.id) & (Activity.tenant_id == Session.tenant_id)
    ).filter(Activity.event_type == "page_view", Activity.created_at >= start, Activity.created_at <= now)
    if tenant_id is not None:
        query = query.filter(Activity.tenant_id == tenant_id, Session.tenant_id == tenant_id)
    limit = 30000
    records = query.order_by(Activity.created_at.desc(), Activity.id.desc()).limit(limit + 1).all()
    step = timedelta(hours=1) if days == 1 else timedelta(days=1)
    bins = [{} for _ in range(24 if days == 1 else days)]
    locations, visits, pages, cache = {}, {}, Counter(), {}
    for sid, at, path, raw, ip, country, city in reversed(records[:limit]):
        try:
            info = json.loads(raw or "{}")
        except (ValueError, TypeError):
            info = {}
        if not isinstance(info, dict):
            info = {}
        if sid not in locations:
            if ip not in cache:
                cache[ip] = locate(ip)
            geo = cache[ip]
            locations[sid] = ", ".join(dict.fromkeys(filter(None, [
                geo.get("city") or city, geo.get("country") or country]))) or "Unknown"
        bucket = bins[min(len(bins)-1, (at-start)//step)]
        bucket[sid] = locations[sid]
        key = (sid, str(info.get("visit") or ""))
        visit = visits.setdefault(key, [source_label(info.get("source")), None])
        seconds = info.get("seconds")
        if isinstance(seconds, int) and 0 <= seconds <= 86400:
            visit[1] = (visit[1] or 0) + seconds
        pages[(path or "/").split("?")[0].split("#")[0]] += 1

    def ranked(values, size=5):
        return Counter(values).most_common(size)

    timed = [seconds for _, seconds in visits.values() if seconds is not None]
    return {
        "visitors": len(locations), "visits": len(visits), "views": sum(pages.values()),
        "seconds": round(sum(timed)/len(timed)) if timed else None,
        "locations": ranked(locations.values()), "pages": pages.most_common(5),
        "sources": ranked(source for source, _ in visits.values()),
        "limited": len(records) > limit,
        "series": [{"start": (start + i*step).isoformat() + "Z", "count": len(group),
                    "locations": ranked(group.values(), 3)} for i, group in enumerate(bins)],
    }
