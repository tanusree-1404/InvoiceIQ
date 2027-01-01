import json
import os
import secrets
import sqlite3
import sys
import time
from contextlib import closing
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Lock
from urllib.parse import unquote

ROOT = Path(__file__).resolve().parent
if (ROOT/'.packages').exists():
    sys.path.insert(0, str(ROOT/'.packages'))
from engine import extract, parse, decide
from samples import invoice, EXAMPLES, ORDERS, VENDORS

DB = os.environ.get('INVOICE_DB', str(ROOT/'runs.sqlite'))
pdf_lock = Lock()

def connect():
    db = sqlite3.connect(DB, timeout=30)
    db.row_factory = sqlite3.Row
    return db

def initialize():
    with closing(connect()) as db, db:
        db.execute('''CREATE TABLE IF NOT EXISTS runs (
            id INTEGER PRIMARY KEY, workspace TEXT, invoice_key TEXT, vendor TEXT,
            po TEXT, total INTEGER, decision TEXT, result TEXT, document BLOB)''')
        db.execute('CREATE INDEX IF NOT EXISTS history ON runs(workspace, decision, vendor, invoice_key)')

def process(db, workspace, name, data, progress):
    start = time.monotonic()
    progress('Document received', name)
    with pdf_lock:
        text, method, uncertain = extract(data)
    progress('Read PDF', method)
    fields = parse(text)
    db.execute('BEGIN IMMEDIATE')
    decision, reason, checks = decide(db, workspace, fields, text, uncertain, progress)
    result = dict(name=name, fields=fields, method=method, decision=decision, reason=reason,
                  checks=checks, elapsed=round(time.monotonic()-start, 2), time=int(time.time()))
    key = ''.join(c for c in fields['number'] if c.isalnum())
    cursor = db.execute('INSERT INTO runs VALUES(NULL,?,?,?,?,?,?,?,?)',
                        (workspace,key,fields['vendor'],fields['po'],fields['total'],decision,json.dumps(result),data))
    db.commit()
    return dict(result, id=cursor.lastrowid)

class Handler(BaseHTTPRequestHandler):
    def respond(self, data, kind='application/json', status=200):
        if not isinstance(data, bytes):
            data = json.dumps(data).encode()
        self.send_response(status)
        self.send_header('Content-Type',kind)
        self.send_header('Cache-Control','no-store')
        self.send_header('Content-Length',str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def workspace(self):
        token = self.headers.get('Cookie','').partition('invoice_session=')[2].split(';')[0]
        if len(token)==48 and all(c in '0123456789abcdef' for c in token):
            return token
        return None

    def do_GET(self):
        if self.path in ('/', '/style.css', '/ui.js'):
            filename, kind = {'/':('index.html','text/html'),'/style.css':('style.css','text/css'),
                              '/ui.js':('ui.js','text/javascript')}[self.path]
            self.respond((ROOT/filename).read_bytes(),kind+'; charset=utf-8')
            return
        if self.path.startswith('/sample/') and self.path[8:].isdigit():
            index = int(self.path[8:])
            if index < len(EXAMPLES):
                with pdf_lock:
                    data = invoice(*EXAMPLES[index][1:])
                self.respond(data,'application/pdf')
                return
        with closing(connect()) as db:
            if self.path=='/history':
                token = self.workspace()
                if not token:
                    token = secrets.token_hex(24)
                    with pdf_lock:
                        seed = invoice('INV-3099','PO-1051',7)
                    process(db,token,'INV-3099.pdf',seed,lambda *_: None)
                rows = db.execute('SELECT id,result FROM runs WHERE workspace=? ORDER BY id DESC',(token,))
                runs = [dict(json.loads(row['result']),id=row['id']) for row in rows]
                self.send_response(200)
                self.send_header('Set-Cookie',f'invoice_session={token}; Path=/; HttpOnly; SameSite=Strict')
                self.send_header('Content-Type','application/json')
                self.send_header('Cache-Control','no-store')
                self.end_headers()
                self.wfile.write(json.dumps(dict(runs=runs, samples=[s[0] for s in EXAMPLES], orders=ORDERS, vendors=VENDORS)).encode())
                return
            if self.path.startswith('/pdf/') and self.path[5:].isdigit():
                row = db.execute('SELECT document FROM runs WHERE workspace=? AND id=?',(self.workspace(),self.path[5:])).fetchone()
                if row:
                    self.respond(row[0],'application/pdf')
                    return
        self.respond({},status=404)

    def do_POST(self):
        workspace = self.workspace()
        if self.path!='/process' or not workspace or self.headers.get('X-Invoice')!='1':
            return self.respond({'error':'Refresh the dashboard and try again.'},status=403)
        size = int(self.headers.get('Content-Length','0'))
        if not 0 < size <= 10*1024*1024:
            return self.respond({'error':'Upload a PDF up to 10 MB.'},status=400)
        data = self.rfile.read(size)
        if not data.startswith(b'%PDF-'):
            return self.respond({'error':'Choose a valid PDF.'},status=400)
        name = unquote(self.headers.get('X-Name','Invoice.pdf'))[:160]
        self.send_response(200)
        self.send_header('Content-Type','application/x-ndjson')
        self.send_header('X-Accel-Buffering','no')
        self.end_headers()
        def send(event):
            self.wfile.write((json.dumps(event)+'\n').encode())
            self.wfile.flush()
        try:
            with closing(connect()) as db:
                result = process(db,workspace,name,data,lambda stage,detail: send(dict(stage=stage,detail=detail)))
            send({'result':result})
        except Exception as exc:
            print(type(exc).__name__, str(exc), flush=True)
            send({'error':str(exc) if isinstance(exc,ValueError) else 'Unable to read this PDF. Check that it opens and is unlocked.'})

if __name__=='__main__':
    initialize()
    desktop = '--desktop' in sys.argv
    host = '127.0.0.1' if desktop else os.environ.get('HOST','127.0.0.1')
    port = 23571 if desktop else int(os.environ.get('PORT','23571'))
    try:
        server = ThreadingHTTPServer((host,port),Handler)
    except OSError:
        if not desktop:
            raise
        server = ThreadingHTTPServer((host,0),Handler)
    with server:
        address = f'http://{host}:{server.server_port}/'
        print(f'InvoiceIQ running at {address}',flush=True)
        if desktop:
            print('Keep this window open. If the browser does not open, copy the address above.')
            try:
                os.startfile(address)
            except OSError:
                print('Open the address above in your browser.')
        server.serve_forever()
