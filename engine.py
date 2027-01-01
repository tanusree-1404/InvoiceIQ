import re
from datetime import date
from decimal import Decimal
from functools import lru_cache
from io import BytesIO

import pypdfium2 as pdfium
from samples import ORDERS, VENDORS

@lru_cache(maxsize=1)
def reader():
    from rapidocr_onnxruntime import RapidOCR
    return RapidOCR(intra_op_num_threads=2, inter_op_num_threads=1)

def extract(data):
    pages = []
    scanned = False
    uncertain = False
    with pdfium.PdfDocument(data) as doc:
        if not 1 <= len(doc) <= 8:
            raise ValueError('Use a PDF with 1–8 pages.')
        for page in doc:
            if max(page.get_size()) > 2200:
                raise ValueError('Page size exceeds the supported limit.')
            text = page.get_textpage().get_text_range().strip()
            if len(text) < 50:
                scanned = True
                image = page.render(scale=2).to_pil()
                buffer = BytesIO()
                image.save(buffer, format='PNG')
                results, _ = reader()(buffer.getvalue())
                text = '\n'.join(row[1] for row in results or [])
                uncertain |= any(row[2] < .85 for row in results or [])
            pages.append(text)
    return '\n'.join(pages), 'OCR' if scanned else 'PDF text', uncertain

def parse(text):
    def field(pattern):
        matches = re.findall(pattern, text, re.I | re.M)
        values = {v.strip().upper() for v in matches}
        return values.pop() if len(values) == 1 else ''
    def amount(label):
        raw = field(r'\b(?:' + label + r')\s*[:\-]?\s*(?:INR|₹|Rs\.?)?\s*([\d,]+(?:\.\d{1,2})?)(?![.\d])')
        if not raw:
            return None
        return int(Decimal(raw.replace(',', '')) * 100)
    number = field(r'\binvoice\s*(?:no\.?|number|#|id)\s*[:#]?\s*([\w./-]+)')
    po = field(r'\b(?:PO|purchase order)\s*(?:number|no\.?|#)?\s*[:#-]?\s*(?:PO[- ]?)?([0-9]+)\b')
    day = field(r'\b(?:invoice\s*date|date)\s*[:]?\s*(\d{4}-\d{2}-\d{2})')
    try:
        date.fromisoformat(day)
    except ValueError:
        day = ''
    vendors = [v for v in VENDORS if re.search(r'\b'+re.escape(v)+r'\b', text, re.I)]
    currency = field(r'\b(INR|USD|EUR|GBP)\b')
    if '₹' in text:
        currency = 'INR' if not re.search(r'\b(USD|EUR|GBP)\b', text, re.I) else ''
    return dict(number=number, po='PO-'+po if po else '', date=day,
                vendor=vendors[0] if len(vendors)==1 else '', currency=currency,
                subtotal=amount('sub ?total'), tax=amount('tax|gst'),
                total=amount('grand total|total|amount due'))

def money(value):
    return f'₹{Decimal(value)/100:,.2f}'

def decide(db, workspace, fields, text, uncertain, progress):
    f = fields
    checks = []
    def check(name, passed, detail):
        checks.append(dict(name=name, passed=passed, detail=detail))
        progress(name, detail)
    missing = [k for k in ('number','vendor','date','currency','subtotal','tax','total')
               if f[k] is None or f[k] == '']
    if uncertain:
        missing.append('low OCR confidence')
    check('Invoice details', not missing, 'Verify '+', '.join(missing) if missing else 'Required fields present')
    vendor = f['vendor']
    check('Vendor', VENDORS.get(vendor, False), vendor+' • '+('Approved' if VENDORS.get(vendor) else 'Unapproved') if vendor else 'Vendor missing or ambiguous')
    key = ''.join(c for c in f['number'] if c.isalnum())
    if not key:
        check('Invoice ID', False, 'Enter a valid invoice number')
    previous = db.execute('SELECT id, total, po FROM runs WHERE workspace=? AND vendor=? AND invoice_key=? AND decision="Approved"',
                          (workspace, vendor, key)).fetchone()
    duplicate = previous and not missing and previous['total']==f['total'] and previous['po']==f['po']
    check('Duplicate check', not previous, f"Previously approved in run #{previous['id']}" if previous else 'No prior approval for this vendor and invoice ID')
    order = next((o for o in ORDERS if o[0]==f['po'] and o[1]==vendor), None)
    if not order:
        candidates = [o[0] for o in ORDERS if o[1]==vendor and o[2].lower() in text.lower()]
        detail = 'No matching vendor and PO' if f['po'] else 'PO reference missing'
        if candidates:
            detail += ' • Candidates by vendor and item: '+', '.join(candidates)
        check('Purchase order', False, detail)
    else:
        po, _, item, units, price, rate = order
        check('Purchase order', True, po+' • '+item)
        net, tax, total = f['subtotal'], f['tax'], f['total']
        valid = (f['currency']=='INR' and None not in (net,tax,total) and total>0
                 and net+tax==total and net*rate==tax*100)
        check('Tax and total', valid, f'{rate}% PO tax • '+('Subtotal and tax reconcile' if valid else 'Check currency, tax and total'))
        line = re.search(re.escape(item)+r'\s+(?:Qty\s+)?(\d+)\s+(?:Unit price\s+)?([\d,]+(?:\.\d+)?)\s+(?:Amount\s+)?([\d,]+(?:\.\d+)?)', text, re.I)
        qty = int(line[1]) if line else 0
        match = bool(line and 0 < qty <= units and Decimal(line[2].replace(',',''))==price
                     and Decimal(line[3].replace(',',''))*100==net==qty*price*100)
        check('Line item', match, f'{qty} × {money(price*100)} • {item}' if match else 'Verify quantity, price and line amount')
        used = db.execute('SELECT COALESCE(SUM(total),0) FROM runs WHERE workspace=? AND po=? AND decision="Approved"', (workspace,po)).fetchone()[0]
        balance = units*price*(100+rate)-used
        enough = total is not None and total<=balance
        detail = 'Available '+money(balance)
        if total is not None:
            detail += ' • '+('Remaining '+money(balance-total) if enough else 'Over by '+money(total-balance))
        check('PO balance', enough, detail)
    failed = [c for c in checks if not c['passed']]
    if duplicate:
        return 'Rejected', 'Duplicate of approved run #'+str(previous['id']), checks
    if failed:
        return 'Review', failed[0]['detail'], checks
    return 'Approved', 'Invoice matches the PO and available balance.', checks
