from io import BytesIO
from reportlab.pdfgen.canvas import Canvas
import pypdfium2 as pdfium

VENDORS = {'Apex Systems': True, 'Northline Office': True, 'Cascade Labs': True,
           'Meridian Goods': False}
# PO number, vendor, description, quantity, unit price, tax percentage
ORDERS = [
    ('PO-1042', 'Apex Systems', 'Cloud hosting', 12, 5000, 0),
    ('PO-1051', 'Northline Office', 'Office chairs', 10, 10000, 0),
    ('PO-1060', 'Cascade Labs', 'Support plan', 1, 100000, 18),
    ('PO-1061', 'Cascade Labs', 'Support plan', 1, 100000, 18),
]
# Name, invoice, PO, quantity, scanned
EXAMPLES = [
    ('Exact match', 'INV-2048', 'PO-1042', 12, False),
    ('Over PO balance', 'INV-3104', 'PO-1051', 4, False),
    ('Duplicate scan', 'INV-3099', 'PO-1051', 7, True),
    ('Missing PO', 'INV-4091', 'PO-1060', 1, False),
    ('Tax included', 'INV-4092', 'PO-1061', 1, False),
]

def invoice(number, po, quantity, scanned=False):
    _, vendor, item, _, price, rate = next(o for o in ORDERS if o[0] == po)
    net = price * quantity
    tax = net * rate // 100
    out = BytesIO()
    pdf = Canvas(out, pagesize=(540, 650))
    def label(x, y, value, size=13, bold=False):
        pdf.setFont('Helvetica-Bold' if bold else 'Helvetica', size)
        pdf.drawString(x, y, value)
    label(40, 585, vendor, 23, True)
    label(384, 585, 'INVOICE', 18, True)
    label(40, 529, 'Bill to')
    label(40, 504, 'Harbor Retail Pvt Ltd', 15, True)
    label(275, 529, 'Invoice No: ' + number)
    label(275, 504, 'Invoice Date: 2026-05-10')
    if number != 'INV-4091':
        label(275, 479, 'PO Number: ' + po)
    pdf.line(40, 437, 500, 437)
    for x, heading, value in zip([40, 245, 302, 412], ['Description', 'Qty', 'Unit price', 'Amount'],
                                 [item, str(quantity), f'{price:,}', f'{net:,}']):
        label(x, 414, heading, 12, True)
        label(x, 372, value, 16)
    pdf.line(40, 340, 500, 340)
    label(40, 303, 'Currency: INR')
    label(274, 303, f'Subtotal: INR {net:,.2f}')
    label(274, 270, f'Tax: INR {tax:,.2f}')
    label(274, 226, f'Total: INR {net+tax:,.2f}', 16, True)
    label(40, 54, 'Sample invoice for demonstration', 10)
    pdf.save()
    if not scanned:
        return out.getvalue()
    with pdfium.PdfDocument(out.getvalue()) as doc:
        img = doc[0].render(scale=2).to_pil().copy()
    scan = BytesIO()
    img.save(scan, format='PDF', resolution=144)
    return scan.getvalue()
