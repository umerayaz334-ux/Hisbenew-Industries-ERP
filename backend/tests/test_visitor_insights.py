import unittest
import json
from datetime import datetime, timedelta
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from app.services.visitor_insights import Activity, Session as Visitor, visitor_insights


class TestVisitorInsights(unittest.TestCase):
    def test_insights(self):
        engine = create_engine("sqlite://")
        Visitor.__table__.create(engine)
        Activity.__table__.create(engine)
        now = datetime(2026, 1, 10)
        with Session(engine) as db:
            for sid in [1, 2, 3]:
                db.add(Visitor(id=sid, session_id=str(sid), tenant_id=2 if sid==3 else 1, country="Canada"))
            for sid, source, seconds, hours in [(1,"Google",30,2),(1,"Google",60,1),(2,None,None,2),(3,"Bing",400,1),(2,"Facebook",400,25)]:
                db.add(Activity(visitor_session_id=sid, session_id=str(sid), tenant_id=2 if sid==3 else 1,
                                event_type="page_view", page_path="/products?x=1", created_at=now-timedelta(hours=hours),
                                details=json.dumps(dict(source=source,seconds=seconds))))
            db.commit()
            data = visitor_insights(db,1,1,now,lambda ip:{})
            assert data["views"]==3 and data["visitors"]==2 and data["seconds"]==90
            assert data["pages"]==[("/products",3)]
            assert dict(data["sources"])=={"Google":1,"Unknown":1}
            assert data["series"][-2]["locations"]==[("Canada",2)]
            assert visitor_insights(db,4,7,now,lambda ip:{})["views"]==0
