"""Read only the selected Cuterex payout orders. No ERP writes."""
import base64
import datetime as dt
import json
import os
from pathlib import Path
import re
import sqlite3
from difflib import SequenceMatcher


def norm(s):
    return re.sub('[^A-Z0-9]', '', (s or '').upper())


def day(s):
    return dt.date.fromisoformat(s[:10]) if s else None


def build(db, source):
    db.row_factory = sqlite3.Row
    tenant, = db.execute("SELECT id FROM tenants WHERE lower(slug)='cuterex' AND status='active'").fetchall()
    tid = tenant[0]
    orders = db.execute("""
        SELECT o.*, c.name, c.company_name, s.tracking_number, s.shipped_at, s.package_weight_kg
        FROM orders o LEFT JOIN customers c ON c.id=o.customer_id AND c.tenant_id=o.tenant_id
        LEFT JOIN shipping s ON s.order_id=o.id AND s.tenant_id=o.tenant_id
        WHERE o.tenant_id=?""", (tid,)).fetchall()
    rows = source['rows']
    review = []
    candidates = {}
    used = set()
    for idx, r in enumerate(rows):
        r.update(key='p'+str(idx), items=[], matched=False, options=[])
        code = norm(r['code'])
        matches = []
        for o in orders:
            names = [o[k] for k in ('name','company_name','import_customer_name',
                                     'import_customer_company_name','import_shipping_name','import_contact_name') if o[k]]
            order = norm(o['order_no'])
            verified_name = any(norm(r['name']) in norm(n) for n in names)
            close = SequenceMatcher(None,code,order).ratio()>=0.8
            amount_match = any(abs(float(o[col] or 0)-float(r['usd']))<0.005 for col in ('expected_payout_usd','received_payout_usd'))
            if idx in (20,29) and (SequenceMatcher(None,code,order).ratio()>=.65 or amount_match or any(norm(r['name'])[:6] in norm(n) for n in names)):
                review.append([idx,o['order_no'],o['order_date'],o['expected_payout_date'],o['expected_payout_usd'],o['received_payout_usd'],o['order_total_usd'],names[:4]])
            if code:
                if order not in (code, 'FAIRE'+code) and not (verified_name and (close or amount_match)):
                    continue
            elif not verified_name:
                continue
            matches.append((o,names))
        if len(matches) != 1:
            continue
        o,names = matches[0]
        if o['id'] in used:
            continue
        used.add(o['id'])
        r.update(matched=True,code=o['order_no'].lstrip('#'),source=r['code'],check=code!=norm(o['order_no']))
        companies = {norm(r['name']), norm(o['import_customer_company_name']), norm(o['company_name'])}
        r['person'] = next((o[k].strip() for k in ('import_contact_name','import_shipping_name','import_customer_name','name')
                            if o[k] and norm(o[k]) not in companies and '@' not in o[k] and len(o[k])<100), '')
        for item in db.execute("""
            SELECT i.id, i.quantity, p.article_no, p.name, p.image_url FROM order_items i
            JOIN products p ON p.id=i.product_id AND p.tenant_id=i.tenant_id
            WHERE i.order_id=? AND i.tenant_id=? ORDER BY i.id""",(o['id'],tid)):
            r['items'].append(dict(id='i'+str(item['id']),qty=item['quantity'],sku=item['article_no'],
                                   name=item['name'],image=item['image_url'] or source['images'].get(item['article_no'])))
        for l in source['ledger']:
            tracking = norm(o['tracking_number'])
            exact = len(tracking)>=6 and tracking in (norm(l['track']),norm(l['ref']))
            full = norm(l['name']) in map(norm,names) and len(l['name'].split())>=2
            first = norm(re.sub(r'^MR\s+', '',l['name'], flags=re.I))
            partial = len(first)>=3 and any(first==norm(n.split()[0]) for n in names if n.strip())
            ship = day(o['import_ship_date'] or o['shipped_at'])
            ld = day(l['day'])
            if not exact:
                if not (full or partial) or ld < day(o['order_date'])-dt.timedelta(days=2):
                    continue
                if r['date'] and ld>day(r['date'])+dt.timedelta(days=3):
                    continue
                if not full and ship and abs((ld-ship).days)>10:
                    continue
            option = {k:l[k] for k in ('ref','day','service','kg','amount')}
            option['reason'] = 'Tracking' if exact else 'Full name' if full else 'First name'
            if l.get('supplement'):
                option['dispatch'] = ship.isoformat() if ship else ''
                option['orderWeight'] = o['package_weight_kg']
                option['orderDate'] = str(o['order_date'])[:10]
            option['verified'] = exact or full
            r['options'].append(option)
            candidates.setdefault(l['ref'],[]).append(option)
    for r in rows:
        for option in r['options']:
            group = candidates[option['ref']]
            if len(group)>1 or len(r['options'])>1:
                option['verified'] = (option['reason']=='Tracking'
                    and sum(c['reason']=='Tracking' for c in group)==1
                    and sum(c['reason']=='Tracking' for c in r['options'])==1)
    for idx in (20,29):
        target = norm(rows[idx]['code'])
        for o in orders:
            if any(target in norm(o[field]) for field in ('notes','payout_notes','order_no','label_file_name')) or any(
                    norm(o[field]) in ('KATIEPERRY','JACKIEPEAVY') for field in ('name','import_shipping_name','import_contact_name','import_customer_name')):
                review.append(['erp',idx,o['order_no'],o['order_date'],o['received_payout_usd'],o['order_total_usd']])
        for f in db.execute('SELECT * FROM fulfillment_orders WHERE tenant_id=?',(tid,)):
            if target in norm(f['fulfillment_order_no']) or target in norm(f['notes']) or norm(rows[idx]['name'])[:6] in norm(f['customer_name']):
                review.append(['fulfill',idx,f['fulfillment_order_no'],f['created_at']])
        for m in db.execute('SELECT reference,note FROM stock_movements WHERE tenant_id=?',(tid,)):
            if target in norm(m['reference']) or target in norm(m['note']):
                review.append(['stock',idx,m['reference']])
    if os.getenv('REVIEW_KEY'):
        from cryptography.fernet import Fernet
        Path('candidates.enc').write_bytes(Fernet(os.environ['REVIEW_KEY'].encode()).encrypt(json.dumps(review).encode()))
    return rows


if __name__ == '__main__':
    root = Path(os.getenv('ERP_ROOT') or 'C:/HisbenewERP')
    db = sqlite3.connect((root/'backend'/'hisbenew_industries.db').as_uri()+'?mode=ro',uri=True)
    seed = json.loads(base64.b64decode(os.environ['SEED']))
    supplement = json.loads(base64.b64decode(os.environ['ADDENDUM']))
    for entry in seed['ledger']:
        entry['amount'] = supplement['corrections'].get(entry['ref'], entry['amount'])
    references = {entry['ref'] for entry in seed['ledger']}
    seed['ledger'].extend(dict(entry,supplement=True) for entry in supplement['extra'] if entry['ref'] not in references)
    rows = build(db,seed)
    catalog = [dict(sku=sku,name=name,image=image or seed['images'].get(sku))
               for sku,name,image in db.execute(
                   "SELECT article_no, name, image_url FROM products WHERE tenant_id="
                   "(SELECT id FROM tenants WHERE lower(slug)='cuterex' AND status='active') ORDER BY article_no")]

    db.close()
    count = sum(r['matched'] for r in rows)
    print('Orders matched:',count,'of',len(rows))
    if count < 1:
        raise SystemExit('Check tenant and order number formats')
    from cryptography.fernet import Fernet
    key = base64.urlsafe_b64encode(bytes.fromhex(os.environ['SYNC']))
    Path("selected.enc").write_bytes(Fernet(key).encrypt(json.dumps(dict(rows=rows,catalog=catalog)).encode()))

