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


def set_destination(row, address, country, source):
    address = re.sub(r',?\s*\+1 [\d ()-]+$', '', (address or '').strip())
    address = re.sub(r'\s*\((Residential|Commercial) address\)$', '', address, flags=re.I)
    if address.lower() in ('-', 'n/a', 'unknown', 'none'):
        address = ''
    if address:
        row.update(destination=address,addressSource=source)
    countries = {'USA':'USA','US':'USA','UNITEDSTATES':'USA','UNITEDSTATESOFAMERICA':'USA',
                 'CA':'Canada','CAN':'Canada','CANADA':'Canada','GB':'UK','UK':'UK','UNITEDKINGDOM':'UK'}
    tail = re.split(r'[,\n]',address)[-1].strip()
    name = countries.get(norm(tail))
    if not name and re.search(r'\b(?:USA|US|UNITED STATES(?: OF AMERICA)?)\.?$',address,re.I):
        name='USA'
    if not name and re.search(r'\bCANADA$',address,re.I):
        name='Canada'
    if not name and re.search(r'\b[A-Z]\d[A-Z] ?\d[A-Z]\d$',address,re.I):
        name='Canada'
    if not name and re.search(r'\b[A-Z]{2} +\d{5}(?:-\d{4})?$',address,re.I):
        name='USA'
    if name or country:
        row['country']=name or countries.get(norm(country),(country or '').strip()[:45])


def build(db, source):
    db.row_factory = sqlite3.Row
    tenant, = db.execute("SELECT id FROM tenants WHERE lower(slug)='cuterex' AND status='active'").fetchall()
    tid = tenant[0]
    orders = db.execute("""
        SELECT o.*, c.name, c.company_name, c.country, c.shipping_address, c.address, s.tracking_number, s.shipped_at, s.package_weight_kg
        FROM orders o LEFT JOIN customers c ON c.id=o.customer_id AND c.tenant_id=o.tenant_id
        LEFT JOIN shipping s ON s.order_id=o.id AND s.tenant_id=o.tenant_id
        WHERE o.tenant_id=?""", (tid,)).fetchall()
    # Company contacts can be known even when the payout ID is unmatched.
    contacts = {}
    def remember(company, person):
        if not company or not person or norm(company)==norm(person):
            return
        person = person.strip()
        if not re.fullmatch(r"[A-Za-zÀ-ÿ.'’ -]{3,80}",person) or not 2<=len(person.split())<=5:
            return
        if norm(person) in {'UNKNOWN','NOTAVAILABLE','NO NAME','NONAME','NOTPROVIDED'}:
            return
        contacts.setdefault(norm(company), {})[norm(person)] = person

    destinations = {}
    for company, person, address, country in db.execute(
            "SELECT company_name,name,coalesce(nullif(shipping_address,''),address),country FROM customers WHERE tenant_id=?", (tid,)):
        if company and address:
            destinations.setdefault(norm(company),set()).add((address,country))
        remember(company,person)
    for order_row in orders:
        company = order_row['import_customer_company_name'] or order_row['company_name']
        for key in ('import_contact_name','import_customer_name','name'):
            remember(company,order_row[key])
    rows = source['rows']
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
        r['orderDate'] = (o['order_date'] or '')[:10]
        r['shipDate'] = (o['import_ship_date'] or (o['shipped_at'] if
                         str(o['shipping_status']).lower() in ('shipped','delivered','in transit') else '') or '')[:10]
        set_destination(r, o['import_shipping_address'] or o['shipping_address'] or o['address'],
                        o['country'], 'Order shipping' if o['import_shipping_address'] else 'Customer record')
        companies = {norm(r['name']), norm(o['import_customer_company_name']), norm(o['company_name'])}
        r['person'] = next((o[k].strip() for k in ('import_contact_name','import_shipping_name','import_customer_name','name')
                            if o[k] and norm(o[k]) not in companies and '@' not in o[k] and len(o[k])<100), '')
        if not r['person']:
            recipients = {}
            def recipient(value):
                if (value and norm(value) not in companies and
                        re.fullmatch(r"[A-Za-z.' -]{3,80}", value.strip()) and
                        2 <= len(value.split()) <= 5):
                    recipients[norm(value)] = value.strip()
            for label in db.execute(
                    "SELECT to_name FROM easypost_labels WHERE tenant_id=? AND order_kind='sales' AND order_id=? AND mode='production'",
                    (tid, o['id'])):
                recipient(label[0])
            for dispatch in db.execute(
                    "SELECT customer_name FROM fulfillment_orders WHERE tenant_id=? AND fulfillment_order_no IN (?,?)",
                    (tid, o['order_no'], '#'+code)):
                recipient(dispatch[0])
            if not recipients:
                for related in orders:
                    if related['customer_id']==o['customer_id']:
                        for field in ('import_contact_name','import_shipping_name','import_customer_name','name'):
                            recipient(related[field])
            if len(recipients)==1:
                r['person'] = next(iter(recipients.values()))
                r['companyContact'] = True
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
        if not r.get('destination'):
            options = destinations.get(norm(r['name']),set())
            if len(options)==1:
                address,country=next(iter(options))
                set_destination(r,address,country,'Company record')
        people = contacts.get(norm(r['name']), {})
        if not r.get('person') and len(people)==1:
            r['person'] = next(iter(people.values()))
            r['companyContact'] = True
        for option in r['options']:
            group = candidates[option['ref']]
            if len(group)>1 or len(r['options'])>1:
                option['verified'] = (option['reason']=='Tracking'
                    and sum(c['reason']=='Tracking' for c in group)==1
                    and sum(c['reason']=='Tracking' for c in r['options'])==1)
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

