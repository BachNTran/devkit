#!/usr/bin/env python3
"""Drive the built viewer (dist/index.html, or $DEVKIT_DIST) in headless Chrome.

The assertions are written against fixtures/model.json: build with
DEVKIT_FIXTURE=1 (-> dist-check/) and run with DEVKIT_DIST=dist-check.

  python3 tools/shoot.py            # screenshots + assertions
  python3 tools/shoot.py --shots    # screenshots only
  python3 tools/shoot.py --checks   # assertions only

Screenshots go to viewer/shots/. Exit code 1 if any assertion fails.
"""
import os
import re
import sys
import json
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..'))
URL = 'file://' + os.path.join(ROOT, os.environ.get('DEVKIT_DIST', 'dist'), 'index.html')
SHOTS = os.path.join(ROOT, 'shots')
os.makedirs(SHOTS, exist_ok=True)

PHONE = dict(viewport={'width': 390, 'height': 844}, device_scale_factor=2, has_touch=True, is_mobile=True)
DESK = dict(viewport={'width': 1440, 'height': 900}, device_scale_factor=1)

results = []
errors = []


def check(name, ok, info=''):
    results.append((name, bool(ok), info))
    print(('PASS ' if ok else 'FAIL ') + name + (f'  [{info}]' if info else ''), flush=True)
    # engine case line: one case per check, id = slug of the name
    print('DEVKIT-TC VIEW-CHK-' + re.sub(r'[^A-Za-z0-9._-]+', '-', name).strip('-') + (' PASS' if ok else ' FAIL'), flush=True)


def wait_ready(page):
    page.wait_for_selector('[data-ready="1"]', timeout=15000)
    settle(page)


def settle(page, ms=650):
    # layout is async (ELK) + a 260 ms fit animation
    page.wait_for_timeout(ms)


def go(page, slug):
    page.evaluate('h => { location.hash = h }', slug)
    settle(page, 800)


def node(page, nid):
    return page.locator(f'.react-flow__node[data-id="{nid}"]')


def tap(page, loc, phone):
    if phone:
        loc.tap()
    else:
        loc.click()


def search(page, q, phone=False):
    if phone:
        page.locator('[data-testid="search"]').tap()
    else:
        page.keyboard.press('Control+k')
    settle(page, 250)
    page.locator('[data-testid="palette-input"]').fill(q)
    settle(page, 150)
    page.keyboard.press('Enter')
    settle(page, 900)


external = []

# ---------------- live mode against a fake engine (fixture model + an agent feed over /api) ----------------
import threading
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler

LIVE_DIST = os.path.join(ROOT, 'dist-check-live')
FIXTURE = os.path.join(ROOT, 'fixtures', 'model.json')
AGENTS = {'at': '2026-12-19T12:00:00Z', 'agents': [
    {'id': 'viewer', 'role': 'builder', 'item': 'WI-0006', 'release': 'R-0.2.0', 'doing': 'Agents badge and panel', 'state': 'running',
     'started': '2026-12-19T10:00:00Z', 'updated': '2026-12-19T11:58:00Z', 'log': [{'at': '2026-12-19T11:58:00Z', 'state': 'running', 'doing': 'Agents badge and panel'}], 'stale': False,
     'online': True, 'activity': [
        {'at': '2026-12-19T11:50:00Z', 'text': 'read the agents feed spec', 'kind': 'read'},
        {'at': '2026-12-19T11:52:00Z', 'text': 'spawned a tester for the panel', 'kind': 'spawn'},
        {'at': '2026-12-19T11:54:00Z', 'text': 'ran npm run check', 'kind': 'run'},
        {'at': '2026-12-19T11:56:00Z', 'text': 'wire the badge to the feed', 'kind': 'step'},
        {'at': '2026-12-19T11:58:00Z', 'text': 'style the activity list', 'kind': 'step'}]},
    {'id': 'fw-worker', 'role': 'builder', 'item': 'WI-0004', 'release': 'R-0.2.0', 'doing': 'waiting on the tick interface answer', 'state': 'waiting',
     'started': '2026-12-19T09:00:00Z', 'updated': '2026-12-19T09:30:00Z', 'stale': True, 'online': False, 'activity': []},
    {'id': 'director', 'role': 'director', 'doing': 'reviewing WI-0044', 'state': 'running', 'started': '2026-12-19T08:00:00Z', 'updated': '2026-12-19T11:59:30Z', 'stale': False,
     'online': True, 'activity': [{'at': '2026-12-19T11:59:00Z', 'text': 'review the hub layout screenshots', 'kind': 'step'}]},
    {'id': 'engine-worker', 'role': 'builder', 'item': 'WI-0005', 'doing': 'done', 'state': 'done', 'started': '2026-12-18T09:00:00Z', 'updated': '2026-12-18T12:00:00Z', 'stale': False}],
    'releases': [{'id': 'R-0.2.0', 'title': 'Trustworthy readings', 'status': 'in_progress', 'repo': None, 'items': 5, 'done': 1}]}
AGENTS_PUSH = dict(AGENTS, agents=[dict(AGENTS['agents'][0], doing='pushed over SSE', updated='2026-12-19T12:01:00Z')] + AGENTS['agents'][1:])


# SPEC §4.6 chat: one director thread; the SSE stream adds an agent reply and pushes `chat`
CHAT = {'messages': [], 'read': {'human': 0, 'agent': 0}, 'posts': [], 'reads': 0, 'files': {}}
# 'storm': the SSE stream says `changed` every 300 ms for 4 s, as when agents edit files while the owner types
SSE = {'mode': 'normal', 'model_gets': 0}
# SPEC §4.10 approvals: the fake keeps a test passcode in memory (a fake, never a real one) and its tokens;
# every approve/revoke post is kept with its Origin and Authorization headers
APPROVER = {'passcode': None, 'tokens': set(), 'posts': [], 'logins': 0}
# SPEC §4.12 run-checks requests: one run the director reported; POST /api/checks/request queues one (hub origin only)
CHECKS = {'requests': [{'id': 'CR-20261219-0001', 'at': '2026-12-19T10:00:00Z', 'by': 'human', 'status': 'done',
                        'done': {'at': '2026-12-19T10:10:00Z', 'by': 'agent:director', 'result': 'pass', 'summary': 'all checks passed'}}], 'posts': []}
EDITOR = {'info': {'configured': True, 'url': 'http://10.0.0.5:4478', 'root': '/ws', 'token': 'fake-editor-token'}, 'gets': []}
# SPEC §4.13 the user's API key: the fake keeps only a fake test key; every write is kept with its headers
SECRETS = {'key': None, 'posts': []}
def secrets_status():
    return {'anthropicKey': True, 'last4': SECRETS['key'][-4:]} if SECRETS['key'] else {'anthropicKey': False}
def secrets_write(self, method, body):
    auth = self.headers.get('Authorization') or ''
    SECRETS['posts'].append({'method': method, 'body': body, 'origin': self.headers.get('Origin'), 'auth': auth})
    if not self.headers.get('Origin'):
        return self.send_json({'error': 'entering a key happens on the hub only'}, 403)
    if auth.replace('Bearer ', '') not in APPROVER['tokens']:
        return self.send_json({'error': 'the API key needs the passcode: log in on the hub'}, 401)
    if method == 'DELETE':
        had = SECRETS['key'] is not None; SECRETS['key'] = None
        return self.send_json(dict(secrets_status(), removed=had))
    if not re.match(r'^sk-ant-[A-Za-z0-9_-]{16,400}$', body.get('key', '')):
        return self.send_json({'error': 'that is not an Anthropic API key (sk-ant-…, letters, digits, - and _ only)'}, 400)
    SECRETS['key'] = body['key']
    return self.send_json(secrets_status())
def checks_feed():
    done = sorted((r for r in CHECKS['requests'] if r['status'] == 'done'), key=lambda r: r['done']['at'])
    return {'at': '2026-12-19T12:00:00Z', 'pending': [r for r in CHECKS['requests'] if r['status'] == 'pending'], 'last': done[-1] if done else None}
def chat_reset():
    CHAT['messages'] = [
        {'id': 1, 'at': '2026-12-19T11:00:00Z', 'from': 'human', 'text': 'Where are we on the CRC work?'},
        {'id': 2, 'at': '2026-12-19T11:05:00Z', 'from': 'agent', 'text': 'CRC check is **in**; tests next.', 'item': 'WI-0001'},
    ]
    CHAT['read'] = {'human': 1, 'agent': 1}; CHAT['posts'] = []; CHAT['reads'] = 0; CHAT['files'] = {}
def chat_summary():
    ms = CHAT['messages']
    unread = {'human': sum(1 for m in ms if m['from'] == 'agent' and m['id'] > CHAT['read']['human']),
              'agent': sum(1 for m in ms if m['from'] == 'human' and m['id'] > CHAT['read']['agent'])}
    return {'at': '2026-12-19T12:00:00Z', 'threads': [{'agent': 'director', 'messages': len(ms), 'last': ms[-1] if ms else None, 'unread': unread}]}
chat_reset()

# SPEC §4.7 attention: four topics' worth of entries; WI-0001's question carries answer options (recommended second)
THREAD_POSTS = []
def attention_feed():
    E = lambda kind, title, topic, rank, src, at='2026-12-19T09:00:00Z': {'kind': kind, 'title': title, 'topic': topic, 'rank': rank, 'impact': 4, 'urgency': rank / 4,
        'at': at, 'age': 3600, 'source': src, 'link': '/api/x'}
    groups = [
        {'topic': 'sensor-reads', 'entries': [
            E('question', 'Should a CRC failure on the humidity word discard the temperature too?', 'sensor-reads', 10.5, {'type': 'item', 'id': 'WI-0001', 'item': 'WI-0001', 'entry': 2}),
            E('review', 'Show sensor-fault indication after three failures', 'sensor-reads', 4.2, {'type': 'item', 'id': 'WI-0003', 'item': 'WI-0003'})]},
        {'topic': 'hub', 'entries': [
            E('decision', 'Keep the retry count at three', 'hub', 8.0, {'type': 'item', 'id': 'WI-0010', 'item': 'WI-0010', 'entry': 0}),
            E('chat', 'director: 1 unread message', 'hub', 3.1, {'type': 'chat', 'id': 'director', 'agent': 'director'})]},
        {'topic': 'general', 'entries': [
            E('approval', 'SHT3x driver is verified, not approved', 'general', 3.0, {'type': 'module', 'id': 'fw.drv.sht3x', 'module': 'fw.drv.sht3x'})]},
    ]
    for g in groups:
        g['rank'] = g['entries'][0]['rank']; g['count'] = len(g['entries'])
    return {'at': '2026-12-19T12:00:00Z', 'formula': 'rank = impact × urgency', 'total': 5, 'groups': groups}
# SPEC §4.8 backlog: an item, a module with changed files, a doc; POST /api/seen drops what it marks
BACKLOG = {'entries': [], 'seen': []}
def backlog_reset():
    BACKLOG['seen'] = []
    BACKLOG['entries'] = [
        {'kind': 'item', 'id': 'WI-0002', 'title': 'RGB LED blink patterns', 'change': 'new', 'seen': None,
         'links': {'modules': ['fw.drv.rgbled'], 'docs': [], 'facets': [], 'files': ['core/drivers/sht3x/src/sht3x.c']}, 'link': '/api/work/WI-0002'},
        {'kind': 'module', 'id': 'fw.drv.sht3x', 'title': 'SHT3x driver', 'change': 'changed', 'seen': '2026-12-18T10:00:00Z',
         'changed': ['core/drivers/sht3x/src/sht3x.c', 'core/drivers/sht3x/src/sht3x_crc.c', 'core/drivers/sht3x/include/sht3x.h', 'core/drivers/sht3x/module.yaml'],
         'links': {'modules': ['fw.drv.sht3x'], 'docs': ['core/drivers/sht3x/sht3x.md'], 'facets': ['fw.drv.sht3x#runtime'], 'files': []}, 'link': '/api/modules/fw.drv.sht3x'},
        {'kind': 'doc', 'id': 'core/sched/README.md', 'title': 'Scheduler README', 'change': 'new', 'seen': None,
         'links': {'modules': ['fw.sched'], 'docs': ['core/sched/README.md'], 'facets': [], 'files': []}, 'link': '/api/file'}]
backlog_reset()
def backlog_feed():
    return {'at': '2026-12-19T12:00:00Z', 'owner': 'human', 'total': len(BACKLOG['entries']), 'entries': BACKLOG['entries']}

# SPEC §4.9 usage: WI-0001 priced, WI-0006 unpriced (no rate for its model), split director vs agents
def T(msgs, i, o, cw, cr, cost, unpriced=0):
    return {'messages': msgs, 'tokens': {'input': i, 'output': o, 'cache_write': cw, 'cache_read': cr}, 'cost': cost, 'unpriced': unpriced}
USAGE_Q = []
def usage_feed(q):
    USAGE_Q.append(q)
    return {'at': '2026-12-19T12:00:00Z', 'filter': {}, 'logs': {'found': True, 'files': 3}, 'rates': {'file': 'work/usage.yaml', 'count': 1},
        'total': T(60, 120000, 48000, 900000, 3400000, 12.5, 20), 'byRole': {'director': T(30, 70000, 20000, 500000, 2000000, 7.25, 10), 'agent': T(30, 50000, 28000, 400000, 1400000, 5.25, 10)},
        'byItem': [{'item': 'WI-0001', 'release': 'R-0.2.0', 'agents': ['fw-worker'], 'director': T(10, 20000, 8000, 100000, 600000, 3.0), 'agent': T(20, 40000, 20000, 300000, 900000, 6.5), 'total': T(30, 60000, 28000, 400000, 1500000, 9.5)},
                   {'item': 'WI-0006', 'release': 'R-0.2.0', 'agents': ['viewer'], 'director': T(5, 5000, 1000, 0, 10000, 0, 5), 'agent': T(15, 10000, 4000, 0, 20000, 0, 15), 'total': T(20, 15000, 5000, 0, 30000, 0, 20)}],
        'byRelease': [{'release': 'R-0.2.0', 'director': T(15, 25000, 9000, 100000, 610000, 3.0, 5), 'agent': T(35, 50000, 24000, 300000, 920000, 6.5, 15), 'total': T(50, 75000, 33000, 400000, 1530000, 9.5, 20)}],
        'byModel': [], 'bySession': [], 'unattributed': T(10, 45000, 15000, 500000, 1870000, 3.0), 'unpricedModels': ['model-b-1']}

# SPEC §5.4 docs tree: the fake applies create, rename, move and remove to its copy of the fixture tree
DOCS_LIVE = {'docs': None, 'posts': []}


def docs_apply(op):
    import copy
    docs = DOCS_LIVE['docs'] = DOCS_LIVE['docs'] or copy.deepcopy(json.load(open(FIXTURE))['docs'])
    groups = lambda ns: [g for n in ns if n['kind'] == 'group' for g in [n] + groups(n['children'])]
    find = lambda tree, gid: next((g for g in groups(docs) if g['tree'] == tree and g['id'] == gid), None)
    target = lambda: docs if op['tree'] == 'workspace' and not op.get('parent') else (find(op['tree'], op.get('parent') or '') or {'children': None})['children']
    if op['op'] == 'create':
        gid = re.sub(r'[^a-z0-9]+', '-', op['title'].lower()).strip('-')
        lst = target()
        lst.insert(op.get('index', len(lst)), {'kind': 'group', 'id': gid, 'title': op['title'], 'tree': op['tree'], 'children': []})
        return {'group': gid}
    if op['op'] == 'rename':
        find(op['tree'], op['group'])['title'] = op['title']
        return {'group': op['group']}
    if 'doc' in op:
        hits = [(g['children'], n) for g in groups(docs) for n in g['children'] if n['kind'] == 'doc' and n['path'] == op['doc'] and n['tree'] == (op['tree'] if op['op'] == 'remove' else n['tree'])]
        node = None
        for lst, n in hits[:1]:
            lst.remove(n); node = n
        if op['op'] == 'move':
            lst = target()
            lst.insert(op.get('index', len(lst)), dict(node or {'kind': 'doc', 'path': op['doc'], 'title': op['doc'], 'module': 'workspace'}, tree=op['tree']))
        elif not any(n['path'] == op['doc'] for g in groups(docs) for n in g['children'] if n['kind'] == 'doc'):
            find(None, 'unsorted')['children'].append(dict(node, tree=None))
    return {}


def fixture_model():
    m = json.load(open(FIXTURE))
    if DOCS_LIVE['docs'] is not None:
        m['docs'] = DOCS_LIVE['docs']
    for it in m['work']['items']:
        if it['id'] == 'WI-0001':
            it['thread'][2]['options'] = ['Discard both', 'Return a partial reading']
            it['thread'][2]['recommended'] = 1
        if it['id'] == 'WI-0003':  # WRK-20: made from the owner's first chat message
            it['from'] = [{'chat': 'director#1'}]
            m['work']['sources'] = {'chat:director#1': [{'id': 'WI-0003', 'status': it['status']}]}
    return m


class FakeEngine(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def send_json(self, obj, status=200):
        b = json.dumps(obj).encode()
        self.send_response(status); self.send_header('Content-Type', 'application/json'); self.send_header('Content-Length', str(len(b))); self.end_headers(); self.wfile.write(b)

    def do_GET(self):
        p = self.path.split('?')[0]
        if p == '/api/model':
            SSE['model_gets'] += 1
            return self.send_json(fixture_model())
        if p == '/api/attention':
            return self.send_json(attention_feed())
        if p == '/api/backlog':
            return self.send_json(backlog_feed())
        if p == '/api/usage':
            return self.send_json(usage_feed(self.path.split('?', 1)[1] if '?' in self.path else ''))
        if p == '/api/agents':
            return self.send_json(AGENTS)
        if p == '/api/chat':
            return self.send_json(chat_summary())
        if p == '/api/chat/director':
            s = chat_summary()['threads'][0]
            return self.send_json({'devkit': 1, 'agent': 'director', 'messages': CHAT['messages'], 'read': CHAT['read'], 'unread': s['unread']})
        if p.startswith('/api/chat/director/files/'):
            f = CHAT['files'].get(p.rsplit('/', 1)[1])
            if not f:
                self.send_response(404); self.end_headers(); return
            self.send_response(200); self.send_header('Content-Type', f[0]); self.send_header('Content-Length', str(len(f[1]))); self.end_headers(); self.wfile.write(f[1])
            return
        if p == '/api/checks':
            return self.send_json(checks_feed())
        if p == '/api/secrets':
            return self.send_json(secrets_status())
        if p == '/api/editor':  # SPEC §5.3, WI-0077: the link and its (fake) token only to an approver session
            t = (self.headers.get('Authorization') or '').replace('Bearer ', '')
            EDITOR['gets'].append(t in APPROVER['tokens'])
            return self.send_json(dict(EDITOR['info'], session=True) if t in APPROVER['tokens'] else {'configured': True, 'session': False})
        if p == '/api/approver':
            t = (self.headers.get('Authorization') or '').replace('Bearer ', '')
            return self.send_json({'passcode': APPROVER['passcode'] is not None, 'session': t in APPROVER['tokens']})
        if p == '/api/events':
            self.send_response(200); self.send_header('Content-Type', 'text/event-stream'); self.end_headers()
            try:
                self.wfile.write(b'event: hello\ndata: {}\n\n'); self.wfile.flush()
                import time
                if SSE['mode'] == 'storm':
                    time.sleep(1.0)
                    for i in range(14):
                        self.wfile.write(('event: changed\ndata: ' + json.dumps({'file': f'core/x/facets/runtime.facet.yaml', 'n': i}) + '\n\n').encode()); self.wfile.flush()
                        self.wfile.write(('event: agents\ndata: ' + json.dumps(AGENTS_PUSH) + '\n\n').encode()); self.wfile.flush()
                        time.sleep(0.3)
                    time.sleep(3)
                    return
                time.sleep(1.5)
                self.wfile.write(('event: agents\ndata: ' + json.dumps(AGENTS_PUSH) + '\n\n').encode()); self.wfile.flush()
                CHAT['messages'].append({'id': len(CHAT['messages']) + 1, 'at': '2026-12-19T12:01:00Z', 'from': 'agent', 'text': 'pushed reply over SSE'})
                self.wfile.write(('event: chat\ndata: ' + json.dumps(dict(chat_summary(), agent='director')) + '\n\n').encode()); self.wfile.flush()
                time.sleep(3)
            except Exception:
                pass
            return
        f = os.path.join(LIVE_DIST, 'index.html')
        b = open(f, 'rb').read()
        self.send_response(200); self.send_header('Content-Type', 'text/html'); self.send_header('Content-Length', str(len(b))); self.end_headers(); self.wfile.write(b)


def _post(self):
    p = self.path.split('?')[0]
    n = int(self.headers.get('Content-Length') or 0)
    body = json.loads(self.rfile.read(n) or b'{}') if n else {}
    if p == '/api/chat/director':
        mid = len(CHAT['messages']) + 1
        atts = []
        for i, a in enumerate(body.get('attachments') or []):
            import base64
            raw = base64.b64decode(a['data'].split(',', 1)[1])
            image = a.get('type', '') in ('image/png', 'image/jpeg', 'image/webp', 'image/gif')
            name = f"{mid}-{i + 1}." + (a['type'].split('/')[1] if image else 'bin')
            CHAT['files'][name] = (a['type'] if image else 'application/octet-stream', raw)
            atts.append({'name': a.get('name', 'file'), 'file': name, 'type': a.get('type', ''), 'bytes': len(raw), 'image': image})
        m = {'id': mid, 'at': '2026-12-19T12:02:00Z', 'from': 'human', 'text': body.get('text', ''), **({'item': body['item']} if body.get('item') else {}), **({'attachments': atts} if atts else {})}
        CHAT['messages'].append(m); CHAT['posts'].append(body); CHAT['read']['human'] = m['id']
        return self.send_json({'message': m})
    if p in ('/api/approver/setup', '/api/approver/login'):
        if not self.headers.get('Origin'):
            return self.send_json({'error': 'approving happens on the hub only'}, 403)
        if p.endswith('setup'):
            if APPROVER['passcode'] is not None:
                return self.send_json({'error': 'a passcode is already set'}, 409)
            if len(body.get('passcode', '')) < 8 or body.get('passcode') != body.get('confirm'):
                return self.send_json({'error': 'bad passcode'}, 400)
            APPROVER['passcode'] = body['passcode']
        elif body.get('passcode') != APPROVER['passcode']:
            return self.send_json({'error': 'wrong passcode'}, 401)
        APPROVER['logins'] += 1
        tok = f"tok-{APPROVER['logins']}"
        APPROVER['tokens'].add(tok)
        return self.send_json({'token': tok, 'expires': '2026-12-19T13:00:00Z'})
    if p in ('/api/approve', '/api/revoke'):
        auth = self.headers.get('Authorization') or ''
        APPROVER['posts'].append({'path': p, 'body': body, 'origin': self.headers.get('Origin'), 'auth': auth})
        if not self.headers.get('Origin'):
            return self.send_json({'error': 'approving happens on the hub only'}, 403)
        if auth.replace('Bearer ', '') not in APPROVER['tokens']:
            return self.send_json({'error': 'approve needs the passcode: log in on the hub'}, 401)
        return self.send_json({'approvals': [dict(body, by='human:owner')]} if p == '/api/approve' else {'revoked': [body]})
    if p == '/api/secrets/anthropic-key':
        return secrets_write(self, 'POST', body)
    if p == '/api/checks/request':
        CHECKS['posts'].append({'body': body, 'origin': self.headers.get('Origin')})
        if not self.headers.get('Origin'):
            return self.send_json({'error': 'checks are asked for on the hub only'}, 403)
        waiting = [r for r in CHECKS['requests'] if r['status'] == 'pending']
        if waiting:
            return self.send_json({'request': waiting[0], 'queued': False})
        r = dict({'id': f"CR-20261219-{len(CHECKS['requests']) + 1:04d}", 'at': '2026-12-19T12:03:00Z', 'by': 'human', 'status': 'pending'}, **body)
        CHECKS['requests'].append(r)
        return self.send_json({'request': r, 'queued': True})
    if p == '/api/seen':
        BACKLOG['seen'].append(body)
        keep = [] if body.get('all') else [e for e in BACKLOG['entries'] if e['id'] not in (body.get(e['kind'] + 's') or [])]
        marked = len(BACKLOG['entries']) - len(keep); BACKLOG['entries'] = keep
        return self.send_json({'owner': 'human', 'marked': marked})
    if p == '/api/docs/tree':
        DOCS_LIVE['posts'].append(body)
        out = docs_apply(body)
        return self.send_json(dict(out, tree=body['tree'], file='docs.tree.yaml', docs=DOCS_LIVE['docs']))
    if p.startswith('/api/work/') and p.endswith('/thread'):
        THREAD_POSTS.append(dict(body, item=p.split('/')[3]))
        return self.send_json({'entry': body})
    if p == '/api/chat/director/read':
        CHAT['reads'] += 1; CHAT['read']['human'] = len(CHAT['messages'])
        return self.send_json({'read': CHAT['read'], 'unread': chat_summary()['threads'][0]['unread']})
    self.send_response(404); self.end_headers()
FakeEngine.do_POST = _post
def _delete(self):
    if self.path.split('?')[0] == '/api/secrets/anthropic-key':
        return secrets_write(self, 'DELETE', None)
    self.send_response(404); self.end_headers()
FakeEngine.do_DELETE = _delete


def fake_engine():
    srv = ThreadingHTTPServer(('127.0.0.1', 0), FakeEngine)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, f'http://127.0.0.1:{srv.server_address[1]}/'


def open_legend(page):
    # DIA-17: the module tree's legend is folded by default
    if page.locator('[data-testid="legend"]').get_attribute('data-open') != '1':
        page.locator('[data-testid="legend-toggle"]').click()
        settle(page, 150)


def menu_items(page):
    return page.evaluate("""() => [...document.querySelectorAll('[data-testid=context-menu] [role=menuitem]')]
        .map(b => b.dataset.item + (b.getAttribute('aria-disabled') ? ':off' : ''))""")


def pane_point(page, fx0=0.2):
    """A point on the empty canvas (no block, no link, no overlay)."""
    return page.evaluate("""(fx0) => { const r = document.querySelector('[data-testid=canvas]').getBoundingClientRect();
        for (let fy = 0.85; fy > 0.15; fy -= 0.07) for (let fx = fx0; fx < 0.9; fx += 0.06) {
          const x = r.left + r.width * fx, y = r.top + r.height * fy, el = document.elementFromPoint(x, y);
          if (el && el.classList.contains('react-flow__pane')) return { x, y }; } return null; }""", fx0)


def centre(loc):
    b = loc.bounding_box()
    return b['x'] + b['width'] / 2, b['y'] + b['height'] / 2


def attach(page, tag):
    page.on('request', lambda r: (not r.url.startswith(('file:', 'data:', 'blob:'))) and external.append(f'{tag}: {r.url}'))
    page.on('console', lambda m: m.type == 'error' and errors.append(f'{tag}: {m.text}'))
    page.on('pageerror', lambda e: errors.append(f'{tag}: pageerror {e}'))


def shots(browser):
    for name, ctx_opts in (('phone', PHONE), ('desktop', DESK)):
        phone = name == 'phone'
        ctx = browser.new_context(**ctx_opts)
        page = ctx.new_page()
        attach(page, name)
        page.goto(URL)
        wait_ready(page)
        p = lambda s: os.path.join(SHOTS, f'{name}-{s}.png')
        page.screenshot(path=p('01-root'))

        go(page, 'fw-platform--overview')
        page.screenshot(path=p('02-drilled-module'))

        go(page, 'thermo-alarm--runtime')
        page.screenshot(path=p('03-runtime-flow'))

        go(page, 'fw-drv-sht3x--requirements')
        page.screenshot(path=p('04-requirements'))

        go(page, 'thermo-alarm--requirements')
        page.screenshot(path=p('04b-requirements-40-nodes'))

        go(page, 'workspace--work')
        page.screenshot(path=p('05a-work'))
        search(page, 'WI-0001', phone)  # selects + centres the node
        settle(page, 900)
        page.screenshot(path=p('05-work-thread'))
        if phone:
            page.locator('[data-testid="sheet-handle"]').click()
            settle(page, 600)
            page.screenshot(path=p('05b-work-thread-full'))
        page.keyboard.press('Escape')
        settle(page, 300)

        go(page, 'foundation-module--workflow')
        page.screenshot(path=p('06-review-badges'))
        page.locator('[data-testid="review-chip"]').click()
        settle(page, 700)
        page.screenshot(path=p('06b-review-step'))
        page.keyboard.press('Escape')
        settle(page, 300)

        go(page, 'fw-drv-sht3x--runtime')
        page.screenshot(path=p('07-sht3x-runtime-authored-layout'))

        go(page, 'fw-drv-sht3x--tests')
        page.screenshot(path=p('08-tests'))

        go(page, 'fw-drv-sht3x--anatomy')
        page.screenshot(path=p('09-anatomy'))

        go(page, 'fw-sched--runtime')
        page.screenshot(path=p('10-scheduler-states'))
        go(page, 'viewer--ui')
        page.screenshot(path=p('18-style-hints'))
        if not phone:
            go(page, 'fw-drv-sht3x--runtime')
            page.locator('[data-testid="hub-feedback"]').click()
            settle(page, 200)
            page.mouse.click(*centre(node(page, 'crc')))
            page.locator('[data-testid="tree-fw.drv.sht3x"]').click()
            page.mouse.move(*centre(node(page, 'trig')))
            settle(page, 200)
            page.screenshot(path=p('19-hub-note-pick'))
            page.locator('[data-testid="hub-pick-done"]').click()
            page.locator('[data-testid="hub-note-text"]').fill('These two say the same thing; merge them.')
            settle(page, 200)
            page.screenshot(path=p('19b-hub-note-write'))
            page.keyboard.press('Escape')
            page.keyboard.press('Escape')
            settle(page, 200)
        if not phone:
            go(page, 'fw-drv-sht3x--runtime')
            node(page, 'crc').click(button='right')
            settle(page, 300)
            page.screenshot(path=p('16-context-menu'))
            page.keyboard.press('Escape')
            node(page, 'crc').click()
            settle(page, 400)
            page.screenshot(path=p('17-block-doc-feedback'))
            page.keyboard.press('Escape')

        go(page, 'fw-platform--toolchain')
        page.screenshot(path=p('11-toolchain'))

        if phone:
            page.locator('[data-testid="info"]').tap()
            settle(page, 600)
            page.screenshot(path=p('12-module-info'))
            page.keyboard.press('Escape')
            settle(page, 300)
            page.locator('[data-testid="menu"]').tap()
            settle(page, 500)
            page.screenshot(path=p('13-tree-drawer'))
            page.keyboard.press('Escape')
            settle(page, 300)
        else:
            go(page, 'thermo-alarm--runtime')
            node(page, 'sensor').scroll_into_view_if_needed()
            node(page, 'sensor').click()
            settle(page, 500)
            page.screenshot(path=p('12-drill-inspector'))
            page.keyboard.press('Escape')

        go(page, 'thermo-docs--none')
        page.screenshot(path=p('14-empty-module'))

        go(page, 'workspace--overview')
        page.keyboard.press('Control+k') if not phone else page.locator('[data-testid="search"]').tap()
        settle(page, 300)
        page.locator('[data-testid="palette-input"]').fill('sht')
        settle(page, 250)
        page.screenshot(path=p('15-palette'))
        page.keyboard.press('Escape')
        ctx.close()


MINI_DIST = os.path.join(ROOT, 'dist-check-mini')
MINI_MODEL = os.path.join(ROOT, '..', 'engine', 'test', 'fixtures', 'mini.model.json')
view_slug = lambda m, f: re.sub(r'[^a-z0-9]', '-', m.lower()) + '--' + re.sub(r'[^a-z0-9]', '-', (f or 'none').lower())


def engine_export_checks(browser):
    """The viewer on a real engine export (the engine's mini workspace, `devkit export`): every module
    and facet must render, so any drift between what the engine writes and what the viewer reads shows."""
    if not os.path.exists(os.path.join(MINI_DIST, 'index.html')):
        return check('engine-export build exists (npm run check builds dist-check-mini)', False)
    model = json.load(open(MINI_MODEL))
    ctx = browser.new_context(**DESK)
    page = ctx.new_page()
    attach(page, 'checks-engine-export')
    page.goto('file://' + os.path.join(MINI_DIST, 'index.html'))
    wait_ready(page)
    bad, overflow, popups = [], [], []
    for mid, m in model['modules'].items():
        for f in m['facets']:
            go(page, view_slug(mid, f['id']))
            want = len(f['nodes'])
            got = page.locator('.react-flow__node').count()
            if got != want: bad.append(f"{mid}#{f['id']}: {got}/{want}")
            over = page.evaluate('''() => { const out=[]; document.querySelectorAll('.fx-node .fx-label').forEach(el => {
                const n = el.closest('.fx-node'); const r = el.getBoundingClientRect(); const b = n.getBoundingClientRect();
                if (r.right > b.right + 1.5 || r.bottom > b.bottom + 1.5) out.push(n.dataset.nodeId); }); return out; }''')
            overflow += [f"{mid}#{f['id']}:{o}" for o in over]
            leaf = next((n for n in f['nodes'] if n['kind'] != 'group'), None)
            if leaf:
                node(page, leaf['id']).click()
                settle(page, 150)
                t = page.locator('[data-testid="inspector-title"]')
                if not t.count() or t.inner_text().strip() != leaf['label']: popups.append(f"{mid}#{f['id']}:{leaf['id']}")
                page.keyboard.press('Escape')
    nf = sum(len(m['facets']) for m in model['modules'].values())
    check(f'engine export: all {nf} facets of {len(model["modules"])} modules render every block', not bad, '; '.join(bad[:5]))
    check('engine export: no label overflows a block', not overflow, ', '.join(overflow[:5]))
    check('engine export: a block opens its popup with its label', not popups, ', '.join(popups[:5]))
    # what the engine writes, shown as the engine wrote it
    cmd = next(n for n in model['modules']['plat.drv']['facets'][0]['nodes'] if n.get('doc'))
    go(page, view_slug('plat.drv', model['modules']['plat.drv']['facets'][0]['id']))
    node(page, cmd['id']).click()
    settle(page, 200)
    bt = page.locator('[data-testid="block-text"]')
    check('engine export: block text is the doc section the engine resolved', bt.get_attribute('data-source') == 'doc'
          and cmd['doc']['markdown'].strip().split('\n')[0][:20] in bt.inner_text())
    page.locator('[data-testid="details-toggle"]').click()
    settle(page, 150)
    check('engine export: Details shows the engine\'s block hash', cmd['hash'] in page.locator('[data-testid="details-body"]').inner_text())
    page.keyboard.press('Escape')
    tests = [t for m in model['modules'].values() for t in m['tests']]
    tb = page.locator('[data-testid="badge-tests"]').inner_text()
    check('engine export: the tests badge counts the engine\'s results', f"{sum(t['result'] == 'pass' for t in tests)}/{len(tests)}" in tb, tb)
    sysf = next((f for f in model['modules']['workspace']['facets'] if f['id'] == 'system'), None)
    page.locator('[data-testid="tab-system"]').click()
    settle(page, 900)
    check('engine export: the System tab opens the derived system facet', sysf is not None and page.evaluate('location.hash') == '#workspace--system'
          and page.locator('[data-testid="system-subjects"] [data-subject]').count() == len(sysf['nodes']))
    page.locator('[data-testid="tab-releases"]').click()
    settle(page, 300)
    check('engine export: Releases lists the engine\'s releases', page.locator('[data-testid="release-tab"]').count() == len(model['work']['releases']))
    page.locator('[data-testid="tab-docs"]').click()
    settle(page, 300)
    gkey = lambda n: f"{n['tree'] or 'unsorted'}:{n['id']}"
    tops = page.evaluate("[...document.querySelectorAll('[data-testid=docs-list] > [data-group]')].map(e => e.dataset.group)")
    shallow = [c for n in model['docs'] for c in n['children'] if c['kind'] == 'doc']
    check('engine export: Docs shows the engine\'s docs tree, Unsorted last (WI-0069)', tops == [gkey(n) for n in model['docs']] and tops[-1] == 'unsorted:unsorted'
          and page.locator('[data-testid="docs-list"] [data-doc]').count() == len(shallow), str(tops))
    ctx.close()


def checks(browser):
    # ---------------- desktop behaviour ----------------
    ctx = browser.new_context(**DESK)
    page = ctx.new_page()
    attach(page, 'checks-desktop')
    page.goto(URL)
    wait_ready(page)
    check('window.claude undefined still boots', page.evaluate('typeof window.claude') == 'undefined' and page.locator('[data-testid="module-header"]').count() == 1)
    root_hash = page.evaluate('location.hash')
    check('root hash is a plain #slug', re.fullmatch(r'#[a-z0-9-]+', root_hash or '') is not None, root_hash)

    node(page, 'thermo').click()
    settle(page, 400)
    check('click selects without navigating', page.evaluate('location.hash') == root_hash and page.locator('[data-testid="inspector-node"]').count() == 1)
    # DOC-8: label + text first, the rest behind Details
    insp_text = page.locator('[data-testid="inspector-node"]').inner_text()
    check('block popup is lean: label and text, Details closed', page.locator('[data-testid="details-body"]').count() == 0
          and page.locator('[data-testid="block-text"]').count() == 1 and page.locator('[data-testid="details-toggle"]').count() == 1
          and page.locator('[data-testid="target-card"]').count() == 0 and 'hash' not in insp_text.lower() and 'Thermo alarm product' in insp_text, insp_text[:120].replace('\n', ' | '))
    page.locator('[data-testid="details-toggle"]').click()
    settle(page, 200)
    body = page.locator('[data-testid="details-body"]')
    check('Details fold shows ids, hash and opens-links', body.count() == 1 and 'hash' in body.inner_text() and 'thermo' in body.inner_text()
          and page.locator('[data-testid="details-toggle"]').get_attribute('aria-expanded') == 'true')
    check('inspector shows target card', page.locator('[data-testid="target-card"]').count() == 1)
    page.locator('[data-testid="open"]').click()
    settle(page, 800)
    h = page.evaluate('location.hash')
    check('Open navigates to a plain #slug', h != root_hash and re.fullmatch(r'#[a-z0-9-]+', h) is not None, h)
    check('opened thermo-alarm', 'Thermo alarm' in page.locator('[data-testid="module-header"] h1').inner_text())

    page.go_back()
    settle(page, 800)
    check('browser back returns to root', page.evaluate('location.hash') == root_hash, page.evaluate('location.hash'))

    # double-click drills
    node(page, 'fw').dblclick()
    settle(page, 800)
    check('double-click drills into module', page.evaluate('location.hash').startswith('#fw-platform--'), page.evaluate('location.hash'))

    # breadcrumb
    go(page, 'fw-drv-sht3x--runtime')
    page.locator('[data-testid="crumb-fw-platform"]').click()
    settle(page, 700)
    check('breadcrumb navigates to ancestor', page.evaluate('location.hash').startswith('#fw-platform--'), page.evaluate('location.hash'))

    # keyboard: [ ] facets, Backspace parent
    go(page, 'fw-drv-sht3x--runtime')
    page.keyboard.press(']')
    settle(page, 500)
    check('] goes to next facet', page.evaluate('location.hash') == '#fw-drv-sht3x--overview', page.evaluate('location.hash'))
    page.keyboard.press('Backspace')
    settle(page, 500)
    check('Backspace goes to parent', page.evaluate('location.hash').startswith('#fw-drivers--'), page.evaluate('location.hash'))

    # approve clears badge
    go(page, 'thermo-alarm--runtime')
    before = page.locator('.fx-badge').count()
    chip = page.locator('[data-testid="review-chip"]').inner_text()
    node(page, 'valid').click(button='right')
    settle(page, 250)
    page.locator('[data-testid="context-menu"] [data-item="approve"]').click()
    settle(page, 300)
    after = page.locator('.fx-badge').count()
    rv = node(page, 'valid').locator('.fx-node').get_attribute('data-review')
    check('approving a changed node clears its badge', after == before - 1 and rv == 'approved', f'{before}->{after}, review={rv}, chip="{chip}"')
    check('static approve says preview', 'preview' in page.locator('[data-testid="toast"]').inner_text().lower())
    chip2 = page.locator('[data-testid="review-chip"]').inner_text()
    check('review chip count decreases', chip2 != chip, f'{chip} -> {chip2}')

    # palette
    page.keyboard.press('Control+k')
    settle(page, 250)
    page.locator('[data-testid="palette-input"]').fill('rgb status')
    settle(page, 200)
    page.keyboard.press('Enter')
    settle(page, 800)
    check('palette search finds a module and navigates', page.evaluate('location.hash').startswith('#fw-drv-rgbled--'), page.evaluate('location.hash'))
    page.keyboard.press('/')
    settle(page, 200)
    page.locator('[data-testid="palette-input"]').fill('SHT3X-REQ-003')
    settle(page, 200)
    page.keyboard.press('Enter')
    settle(page, 1000)
    sel = page.locator('[data-testid="inspector-title"]').inner_text() if page.locator('[data-testid="inspector-title"]').count() else ''
    check('palette finds a requirement and selects it', page.evaluate('location.hash') == '#fw-drv-sht3x--requirements' and 'SHT3X-REQ-003' in sel, sel)

    # work item thread
    search(page, 'WI-0001')
    check('work item shows thread with open question', page.locator('[data-testid="thread"] [data-open="1"]').count() >= 1)

    # text never overflows node boxes
    over = page.evaluate('''() => { const out=[]; document.querySelectorAll('.fx-node .fx-label, .fx-node [title]').forEach(el => {
        const n = el.closest('.fx-node'); const r = el.getBoundingClientRect(); const b = n.getBoundingClientRect();
        if (r.right > b.right + 1.5 || r.bottom > b.bottom + 1.5) out.push(n.dataset.nodeId); }); return out; }''')
    check('no label overflows its node (work facet)', not over, ','.join(over[:5]))
    ctx.close()

    # ---------------- DOC-7, DIA-9, DIA-10 (owner, 2026-12-19) ----------------
    ctx = browser.new_context(**DESK)
    page = ctx.new_page()
    attach(page, 'checks-edit')
    page.goto(URL + '#fw-drv-sht3x--runtime')
    wait_ready(page)
    node(page, 'crc').click()
    settle(page, 300)
    bt = page.locator('[data-testid="block-text"]')
    check('block text comes from the doc markdown', bt.get_attribute('data-source') == 'doc' and bt.locator('pre').count() == 1
          and bt.locator('ul li').count() >= 2 and bt.locator('h4').count() == 1, bt.get_attribute('data-source') or 'no block text')
    insp = page.locator('[data-testid="inspector"]')
    check('Details stays closed by default; review state hidden in it', page.locator('[data-testid="details-body"]').count() == 0
          and page.locator('[data-testid="review-note"]').count() == 0 and 'changed' in page.locator('[data-testid="details-toggle"]').inner_text()
          and '2 feedback' in page.locator('[data-testid="details-toggle"]').inner_text())
    page.locator('[data-testid="details-toggle"]').click()
    settle(page, 200)
    check('Details open state is kept while moving between blocks', page.locator('[data-testid="details-body"]').count() == 1)
    check('block inspector has no approve button and no feedback box',
          insp.locator('button', has_text=re.compile('approve', re.I)).count() == 0 and insp.locator('textarea, input').count() == 0
          and page.locator('[data-testid="approve"], [data-testid="ask-text"]').count() == 0)
    check('block inspector lists its feedback read-only', page.locator('[data-testid="block-feedback"] li').count() == 2
          and page.locator('[data-testid="block-feedback"] li[data-status="open"]').count() == 2)
    node(page, 'trig').click()
    settle(page, 300)
    check('doc markdown renders tables', page.locator('[data-testid="block-text"] table tr').count() == 4)
    node(page, 'wait').click()
    settle(page, 300)
    check('resolved feedback shows with its resolution', page.locator('[data-testid="block-feedback"] li[data-status="resolved"]').count() == 1
          and 'medium needs 6 ms' in page.locator('[data-testid="block-feedback"]').inner_text())
    page.keyboard.press('Escape')
    settle(page, 200)
    check('module inspector has no approve button and no feedback box', insp.locator('textarea, input').count() == 0
          and insp.locator('button', has_text=re.compile('approve', re.I)).count() == 0
          and page.locator('[data-testid="module-readme"] table').count() == 1)
    check('module README shows images as alt text', '[image: wiring]' in page.locator('[data-testid="module-readme"]').inner_text())

    # state on the block: open feedback count, review marks
    fbc = node(page, 'crc').locator('[data-testid="fb-count"]')
    check('open feedback count shows on the block', fbc.count() == 1 and fbc.inner_text().strip() == '2', fbc.inner_text() if fbc.count() else 'none')
    check('resolved feedback is not counted on the block', node(page, 'wait').locator('[data-testid="fb-count"]').count() == 0)
    check('review state shown by icon marks', node(page, 'crc').locator('[data-mark="changed"] svg').count() == 1
          and node(page, 'err').locator('[data-mark="new"] svg').count() == 1 and node(page, 'trig').locator('[data-mark="approved"]').count() == 1)
    check('legend starts folded (DIA-17)', page.locator('[data-testid="legend"]').get_attribute('data-open') == '0'
          and page.locator('[data-testid="legend"] [data-legend]').count() == 0)
    open_legend(page)
    legend = [page.locator(f'[data-testid="legend"] [data-legend="{k}"]').count() for k in
              ('changed', 'new', 'approved', 'feedback', 'draft-added', 'draft-edited', 'draft-removed', 'draft-link', 'test-fail', 'status-verified')]
    check('legend lists every block mark', all(legend), str(legend))
    check('no buttons on blocks', page.locator('.react-flow__node button').count() == 0)

    # right-click menu on a block
    node(page, 'crc').click(button='right')
    settle(page, 250)
    items = menu_items(page)
    want = {'feedback', 'approve', 'edit', 'delete', 'copy'}
    check('right-click on a block opens its menu', page.locator('[data-testid="context-menu"]').count() == 1
          and want <= {i.split(':')[0] for i in items} and not any(i.endswith(':off') for i in items if i.split(':')[0] in want), ','.join(items))
    check('menu takes keyboard focus', page.evaluate("document.activeElement?.getAttribute('role')") == 'menuitem')
    page.keyboard.press('ArrowDown')
    second = page.evaluate("document.activeElement?.dataset.item")
    check('arrow keys move through the menu', second == items[1].split(':')[0], f'{second} vs {items[:2]}')
    page.keyboard.press('Escape')
    settle(page, 200)
    check('Esc closes the menu', page.locator('[data-testid="context-menu"]').count() == 0)
    page.keyboard.press('Shift+F10')
    settle(page, 200)
    check('Shift+F10 opens the menu of the selected block', page.locator('[data-testid="context-menu"][data-on="node"]').count() == 1)
    page.keyboard.press('Escape')

    # leave feedback from the menu (static: browser storage)
    node(page, 'crc').click(button='right')
    settle(page, 200)
    page.locator('[data-testid="context-menu"] [data-item="feedback"]').click()
    page.locator('[data-testid="feedback-text"]').fill('Check the CRC on every retry too.')
    page.locator('[data-testid="feedback-send"]').click()
    settle(page, 300)
    check('leaving feedback bumps the block count', fbc.inner_text().strip() == '3' and 'browser' in page.locator('[data-testid="toast"]').inner_text())

    # add a block and a link: draft ops, draft bar
    check('no draft bar on a facet without a draft', page.locator('[data-testid="draft-bar"]').count() == 0)
    pt = pane_point(page, 0.45)  # away from the canvas tools on the left
    page.mouse.dblclick(pt['x'], pt['y'])
    settle(page, 300)
    check('double-click on empty canvas adds a block and opens its editor', page.locator('[data-testid="dialog-edit"]').count() == 1)
    page.locator('[data-testid="edit-label"]').fill('Check bus idle')
    page.locator('[data-testid="edit-text"]').fill('Read SDA high before **start**.')
    page.locator('[data-testid="edit-save"]').click()
    settle(page, 300)
    d1 = node(page, 'd-1').locator('.fx-node')
    check('new block renders as a draft', d1.get_attribute('data-draft') == 'added' and 'Check bus idle' in d1.inner_text()
          and d1.locator('[data-mark="draft-added"]').count() == 1)
    sx, sy = centre(node(page, 'd-1').locator('.react-flow__handle.source'))
    tx, ty = centre(node(page, 'trig').locator('.react-flow__handle.target'))
    sx += 2  # the outer half of the handle: its centre sits on the block's edge, where the block itself is hit
    page.mouse.move(sx, sy)
    page.mouse.down()
    page.mouse.move((sx + tx) / 2, (sy + ty) / 2, steps=6)
    page.mouse.move(tx, ty, steps=6)
    page.mouse.up()
    settle(page, 300)
    stored = page.evaluate("JSON.parse(localStorage.getItem('devkit.drafts.v1') || '{}')")
    dr = stored.get('fw.drv.sht3x|runtime') or {}
    check('dragging between blocks adds a draft link', any(e.get('op') == 'add' and e.get('from') == 'd-1' and e.get('to') == 'trig' for e in dr.get('edges', []))
          and page.locator('.react-flow__edge.fx-draft-edge, .react-flow__edge path.fx-draft-edge').count() >= 1, json.dumps(dr.get('edges'))[:160])
    check('draft ops are SPEC §3.2 shaped', any(n.get('op') == 'add' and n.get('id') == 'd-1' and n.get('label') == 'Check bus idle'
          and 'x' in n and 'y' in n and n.get('text') for n in dr.get('nodes', [])) and dr.get('facet') == 'runtime')
    bar = page.locator('[data-testid="draft-bar"]')
    check('draft bar counts the changes', bar.count() == 1 and 'Draft: 2 changes' in bar.inner_text() and 'formalize' in bar.inner_text(), bar.inner_text() if bar.count() else 'none')
    node(page, 'wait').click(button='right')
    settle(page, 200)
    page.locator('[data-testid="context-menu"] [data-item="delete"]').click()
    settle(page, 300)
    node(page, 'trig').click(button='right')
    settle(page, 200)
    page.locator('[data-testid="context-menu"] [data-item="edit"]').click()
    page.locator('[data-testid="edit-label"]').fill('Send measure command')
    page.locator('[data-testid="edit-save"]').click()
    settle(page, 300)
    check('delete and rename become draft ops on the real blocks', node(page, 'wait').locator('.fx-node').get_attribute('data-draft') == 'removed'
          and node(page, 'trig').locator('.fx-node').get_attribute('data-draft') == 'edited' and 'Draft: 4 changes' in bar.inner_text())
    page.screenshot(path=os.path.join(SHOTS, 'desktop-20-draft-edit.png'))
    page.reload()
    wait_ready(page)
    check('static drafts and feedback survive a reload', page.locator('[data-testid="draft-bar"]').count() == 1
          and node(page, 'crc').locator('[data-testid="fb-count"]').inner_text().strip() == '3')
    page.locator('[data-testid="draft-discard"]').click()
    settle(page, 300)
    check('Discard drops the draft', page.locator('[data-testid="draft-bar"]').count() == 0 and node(page, 'd-1').count() == 0
          and node(page, 'wait').locator('.fx-node').get_attribute('data-draft') is None)

    # top bar: Feedback lists every item, open first, and jumps to the block
    page.locator('[data-testid="feedback"]').click()
    settle(page, 250)
    sts = page.evaluate("[...document.querySelectorAll('[data-testid=feedback-panel] button[data-status]')].map(b => b.dataset.status)")
    check('Feedback panel lists open items first', sts and sts == sorted(sts, key=lambda x: x != 'open') and sts.count('open') == 5 and 'resolved' in sts, str(sts))
    page.locator('[data-testid="feedback-panel"] button[data-status]', has_text='Three failures').click()
    settle(page, 900)
    check('Feedback item jumps to its block', page.evaluate('location.hash') == '#thermo-alarm--runtime'
          and 'Reading valid?' in page.locator('[data-testid="inspector-title"]').inner_text())

    # module block with no doc shows the module README; no doc + no README shows inline detail, marked
    go(page, 'workspace--overview')
    node(page, 'fw').click()
    settle(page, 300)
    check('module block without doc shows its README', page.locator('[data-testid="block-text"]').get_attribute('data-source') == 'readme')
    go(page, 'fw-sched--runtime')
    node(page, 'tick').click()
    settle(page, 300)
    check('inline detail only as fallback, marked inline', page.locator('[data-testid="block-text"]').get_attribute('data-source') == 'detail'
          and page.locator('[data-testid="block-text-source"]').inner_text().strip() == 'inline')
    check('a draft from the model renders over the facet', node(page, 'd-1').locator('.fx-node').get_attribute('data-draft') == 'added'
          and 'WFI sleep until next IRQ' in node(page, 'sleep').inner_text() and 'Draft: 5 changes' in page.locator('[data-testid="draft-bar"]').inner_text())
    page.keyboard.press('Escape')

    # DIA-11: a shape per kind, and style hints from the fixed set
    shape = lambda nid: node(page, nid).locator('.fx-node').get_attribute('data-shape')
    go(page, 'foundation-module--workflow')
    kinds = {k: shape(k) for k in ('sw', 'trav', 'note', 'plan')}
    check('kinds draw their own shapes', kinds == {'sw': 'diamond', 'trav': 'cylinder', 'note': 'note', 'plan': None}, str(kinds))
    go(page, 'fw-platform--docs')
    check('doc blocks are documents', shape('port') == 'document')
    go(page, 'viewer--ui')
    st = {k: shape(k) for k in ('store', 'model', 'top', 'pal', 'hdr', 'insp')}
    check('style hints pick shape, accent and icon', st == {'store': 'cylinder', 'model': 'document', 'top': 'cloud', 'pal': 'pill', 'hdr': None, 'insp': None}
          and node(page, 'store').locator('.fx-node').get_attribute('data-accent') == '1' and node(page, 'store').locator('svg.lucide').count() >= 1
          and node(page, 'insp').locator('.fx-node').get_attribute('data-accent') == '1', str(st))
    over = page.evaluate('''() => { const out=[]; document.querySelectorAll('.fx-node .fx-label').forEach(el => {
        const n = el.closest('.fx-node'); const r = el.getBoundingClientRect(); const b = n.getBoundingClientRect();
        if (r.left < b.left - 1.5 || r.right > b.right + 1.5 || r.bottom > b.bottom + 1.5) out.push(n.dataset.nodeId); }); return out; }''')
    check('no label overflows a shape (styled facet)', not over, ','.join(over[:5]))
    open_legend(page)
    check('legend shows the shapes', all(page.locator(f'[data-testid="legend"] [data-legend="shape-{k}"]').count() for k in ('diamond', 'cylinder', 'document', 'note', 'hexagon')))

    # derived facets refuse edits
    go(page, 'fw-drv-sht3x--overview')
    pt = pane_point(page)
    page.mouse.dblclick(pt['x'], pt['y'])
    settle(page, 300)
    refused = page.locator('[data-testid="dialog-edit"]').count() == 0 and 'read-only' in page.locator('[data-testid="toast"]').inner_text()
    page.mouse.click(pt['x'], pt['y'], button='right')
    settle(page, 200)
    pitems = menu_items(page)
    page.keyboard.press('Escape')
    nid = page.locator('.react-flow__node').first.get_attribute('data-id')
    node(page, nid).click(button='right')
    settle(page, 200)
    nitems = menu_items(page)
    page.keyboard.press('Escape')
    check('derived facets refuse edits', refused and 'add:off' in pitems and 'edit:off' in nitems and 'delete:off' in nitems
          and page.locator('[data-testid="draft-bar"]').count() == 0 and page.locator('[data-testid="canvas"]').get_attribute('data-editable') == '0',
          f'{pitems} {nitems}')
    check('derived facets show no review marks', page.locator('[data-mark="approved"], [data-mark="changed"], [data-mark="new"]').count() == 0)
    ctx.close()

    # ---------------- WI-0029: the hub's feedback button (note to the director's inbox) ----------------
    ctx = browser.new_context(**DESK)
    page = ctx.new_page()
    attach(page, 'checks-hubnote')
    page.goto(URL + '#fw-drv-sht3x--runtime')
    wait_ready(page)
    page.locator('[data-testid="fit"]').click()  # the whole flow on screen: the blocks picked below are visible
    settle(page, 400)
    page.locator('[data-testid="hub-feedback"]').click()
    settle(page, 200)
    check('Note button enters pick mode', page.locator('[data-testid="hub-pick-bar"]').count() == 1)
    cx, cy = centre(node(page, 'crc'))
    page.mouse.click(cx, cy)
    page.locator('[data-testid="tree-fw.drv.sht3x"]').click()
    page.locator('[data-testid="changes"]').click()
    settle(page, 200)
    check('picking does not act on what is picked', page.locator('[data-testid="inspector-node"]').count() == 0
          and page.locator('[data-testid="changes-panel"]').count() == 0 and page.evaluate('location.hash') == '#fw-drv-sht3x--runtime')
    check('picks a group: a block, a module and any element', page.locator('[data-testid="hub-pick-mark"]').count() == 3)
    page.locator('[data-testid="changes"]').click()
    settle(page, 150)
    check('clicking a picked thing again drops it', page.locator('[data-testid="hub-pick-mark"]').count() == 2)
    page.locator('[data-testid="hub-pick-done"]').click()
    settle(page, 200)
    kinds = page.evaluate("[...document.querySelectorAll('[data-testid=hub-note-targets] [data-kind]')].map(e => e.dataset.kind)")
    check('note lists the picked targets', kinds == ['block', 'module'], str(kinds))
    page.evaluate('''() => { const b = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), c => c.charCodeAt(0));
        const dt = new DataTransfer(); dt.items.add(new File([b], 'shot.png', { type: 'image/png' }));
        document.querySelector('[data-testid=hub-note-text]').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); }''')
    settle(page, 300)
    check('pasting an image attaches it', page.locator('[data-testid="hub-note-image"]').count() == 1)
    page.locator('[data-testid="hub-note-text"]').fill('These two say the same thing; merge them.')
    page.locator('[data-testid="hub-note-send"]').click()
    settle(page, 300)
    saved = page.evaluate("JSON.parse(localStorage.getItem('devkit.inbox.v1') || '[]')")
    check('static build keeps the note locally and says it was not sent', len(saved) == 1 and [t['kind'] for t in saved[0]['targets']] == ['block', 'module']
          and saved[0]['targets'][0].get('block') == 'crc' and saved[0]['images'][0]['data'].startswith('data:image/png')
          and 'not sent' in page.locator('[data-testid="toast"]').inner_text() and page.locator('[data-testid="hub-note"]').count() == 0)
    page.locator('[data-testid="hub-feedback"]').click()
    settle(page, 150)
    page.keyboard.press('Escape')
    settle(page, 150)
    node(page, 'crc').click()
    settle(page, 250)
    check('Esc leaves pick mode and the canvas works again', page.locator('[data-testid="hub-pick-bar"]').count() == 0
          and page.locator('[data-testid="inspector-node"]').count() == 1)
    ctx.close()

    # ---------------- TESS-4: point and tell, topics, progress, while you were away ----------------
    ctx = browser.new_context(**DESK)
    page = ctx.new_page()
    attach(page, 'checks-tess4')
    page.goto(URL + '#fw-drv-sht3x--runtime')
    wait_ready(page)
    check('first visit shows no away digest', page.locator('[data-testid="away-panel"]').count() == 0 and page.locator('[data-testid="away"]').count() == 0)
    # WI-0010 point and tell
    node(page, 'trig').click(button='right')
    settle(page, 200)
    page.locator('[data-testid="context-menu"] [data-item="ask"]').click()
    settle(page, 200)
    radios = page.locator('[data-testid="ask-target"] input[type=radio]').count()
    check('Request agent work offers a new item or an open item for this module', page.locator('[data-testid="dialog-ask"]').count() == 1 and radios == 3, f'{radios} choices')
    page.locator('[data-testid="ask-text"]').fill('Fill in the error cases')
    page.locator('[data-testid="ask-send"]').click()
    settle(page, 300)
    asks = page.evaluate("JSON.parse(localStorage.getItem('devkit.asks.v1') || '[]')")
    check('the ask is bound to the place (static: kept locally, says not sent)', len(asks) == 1 and asks[0].get('block') == 'trig' and asks[0].get('facet') == 'runtime'
          and 'not sent' in page.locator('[data-testid="toast"]').inner_text())
    pt = pane_point(page)
    page.mouse.click(pt['x'], pt['y'], button='right')
    settle(page, 200)
    check('the canvas menu can ask too', 'ask' in [i.split(':')[0] for i in menu_items(page)])
    page.keyboard.press('Escape')
    # WI-0011 topics + item map
    go(page, 'workspace--work')
    tb = page.locator('.react-flow__node[data-id="topic:sensor-reads"]').bounding_box()
    wb = node(page, 'wi:WI-0001').bounding_box()
    check('the work view groups items by topic', tb is not None and wb is not None and tb['x'] <= wb['x'] and tb['y'] <= wb['y']
          and tb['x'] + tb['width'] >= wb['x'] + wb['width'] and tb['y'] + tb['height'] >= wb['y'] + wb['height'])
    node(page, 'wi:WI-0006').click()
    settle(page, 300)
    check('an item shows every repo and module it touches', page.locator('[data-testid="item-map"] [data-repo]').count() == 2
          and page.locator('[data-testid="item-map"] [data-module]').count() == 2)
    # WI-0012 progress
    page.locator('[data-testid="progress"]').click()
    settle(page, 250)
    pp = page.locator('[data-testid="progress-panel"]')
    rels = page.evaluate("[...document.querySelectorAll('[data-testid=progress-release]')].map(e => e.dataset.release)")
    check('progress: each release in progress is its own group, the rest folded (WI-0058)', rels == ['R-0.2.0']
          and page.locator('[data-testid="progress-planned"]').count() == 1 and page.locator('[data-testid="progress-loose"]').count() == 1, str(rels))
    lanes = page.evaluate("[...document.querySelectorAll('[data-release=\"R-0.2.0\"] [data-testid=progress-diagram] [data-lane]')].map(l => l.dataset.lane + ':' + [...l.querySelectorAll('[data-item]')].map(i => i.dataset.item).join(','))")
    check('progress: a small diagram, items as blocks in their phase lane', lanes == ['planned:', 'doing:WI-0001,WI-0004,WI-0006', 'review:WI-0003', 'done:WI-0002'], str(lanes))
    check('progress: each block says who is on it', 'agent:fw-worker' in pp.locator('[data-item="WI-0001"]').inner_text() and page.locator('[data-testid="progress-bar"]').count() == 1)
    check('progress shows the last report with its files', pp.locator('[data-item="WI-0001"] [data-testid="progress-files"] span').count() == 3)
    check('progress shows open questions with context and what blocks', pp.locator('[data-testid="progress-question"]').count() >= 2
          and 're: ' in pp.locator('[data-testid="progress-question"]').first.inner_text() and pp.locator('[data-item="WI-0004"] [data-testid="progress-blocked"]').count() == 1
          and pp.locator('[data-item="WI-0010"]').count() == 0)
    pp.locator('[data-testid="progress-loose-toggle"]').click()
    settle(page, 150)
    check('progress: work outside a release unfolds with what was asked where', pp.locator('[data-item="WI-0010"] [data-testid="progress-asked"]').count() == 1)
    page.screenshot(path=os.path.join(SHOTS, 'desktop-21-progress.png'))
    pp.locator('[data-item="WI-0004"]').click()
    settle(page, 900)
    check('a progress row jumps to its item', 'Timer tick' in page.locator('[data-testid="inspector-title"]').inner_text() and page.locator('[data-testid="progress-panel"]').count() == 0)
    # WI-0013 while you were away
    page.evaluate('''() => { const k = 'devkit.away.v1:' + 'devkit'; const s = JSON.parse(localStorage.getItem(k));
        s.nodes['fw.drv.sht3x|runtime|crc'] = 'old'; s.items['WI-0001'] = { s: 'planned', n: 3 }; delete s.items['WI-0010'];
        s.feedback['FB-20261217-9b2e'] = 'open'; s.readmes['fw.drv.sht3x'] = 'old'; s.at = '2026-12-01T00:00:00Z'; localStorage.setItem(k, JSON.stringify(s)); }''')
    page.evaluate("location.hash = 'workspace--overview'")
    page.reload()
    wait_ready(page)
    kinds = page.evaluate("[...document.querySelectorAll('[data-testid=away-line]')].map(e => e.dataset.kind)")
    check('away digest opens on return and lists what changed', page.locator('[data-testid="away-panel"]').count() == 1
          and {'blocks', 'item', 'report', 'feedback', 'doc'} <= set(kinds), str(kinds))
    check('away digest lists the files of a report and what waits for review', page.locator('[data-testid="away-files"] span').count() == 3
          and page.locator('[data-testid="away-review"] button').count() >= 1)
    page.screenshot(path=os.path.join(SHOTS, 'desktop-22-away.png'))
    page.locator('[data-testid="away-line"][data-kind="blocks"]').first.click()
    settle(page, 1000)
    check('an away line jumps to the thing', page.evaluate('location.hash') == '#fw-drv-sht3x--runtime'
          and 'Both CRCs valid?' in page.locator('[data-testid="inspector-title"]').inner_text())
    page.locator('[data-testid="away"]').click()
    settle(page, 200)
    page.locator('[data-testid="away-seen"]').click()
    page.reload()
    wait_ready(page)
    check('Mark all seen clears the digest', page.locator('[data-testid="away-panel"]').count() == 0 and page.locator('[data-testid="away"]').count() == 0)
    ctx.close()

    # ---------------- WI-0042: primary bar (DIA-15) and system view (DIA-14) ----------------
    ctx = browser.new_context(**DESK)
    page = ctx.new_page()
    attach(page, 'checks-primary')
    page.goto(URL)
    wait_ready(page)
    tabs = page.evaluate("[...document.querySelectorAll('[data-testid=primary-bar] [role=tab]')].map(t => t.dataset.testid + (t.getAttribute('aria-selected') === 'true' ? '*' : ''))")
    check('primary bar has the seven tabs, one active', sorted(t.rstrip('*') for t in tabs) == ['tab-analysis', 'tab-backlog', 'tab-devkit', 'tab-docs', 'tab-releases', 'tab-system', 'tab-work'] and sum(t.endswith('*') for t in tabs) == 1, str(tabs))
    groups = page.evaluate("[...document.querySelectorAll('[data-testid=primary-bar] [data-nav-group]')].map(g => g.dataset.navGroup + ':' + [...g.querySelectorAll('[role=tab]')].map(t => t.dataset.testid.slice(4)).join(','))")
    check('the page rail is on the left, grouped content then dev kit (WI-0059)', groups == ['content:system,work,releases,docs', 'hub:backlog,analysis', 'devkit:devkit']
          and page.locator('[data-testid="primary-bar"]').bounding_box()['x'] == 0 and page.locator('[data-testid="primary-bar"]').bounding_box()['width'] <= 72, str(groups))
    page.locator('[data-testid="nav-toggle"]').click()
    settle(page, 300)
    nb = page.locator('[data-testid="primary-bar"]').bounding_box()
    check('the rail expands to show labels beside the icons, and collapses again', nb['width'] >= 170 and page.locator('[data-testid="primary-bar"]').get_attribute('data-wide') == '1', str(nb))
    page.locator('[data-testid="nav-toggle"]').click()
    settle(page, 300)
    tb = page.locator('[data-testid="top-bar"]')
    check('the top bar keeps brand, dev kit version, status, agents and chat only', tb.count() == 1 and tb.locator('[data-testid="badge-devkit"]').count() == 1
          and tb.locator('[data-testid="badge-status"]').count() == 1 and tb.locator('[role=tab]').count() == 0 and tb.bounding_box()['height'] <= 49)
    bt = lambda k: page.locator(f'[data-testid="badge-{k}"]').inner_text().replace('\n', ' ')
    check('badges show dev kit version, status, tests and open items', '0.4.0' in bt('devkit') and re.search(r'\d+/\d+', bt('tests')) is not None
          and bt('open').endswith('8'), f"{bt('devkit')} | {bt('status')} | {bt('tests')} | {bt('open')}")
    kb, mb = page.locator('[data-testid="badge-devkit"]').bounding_box(), page.locator('[data-testid="top-bar"]').bounding_box()
    check('the dev kit version sits beside the brand at the top', kb and kb['x'] < 260 and kb['y'] < mb['y'] + mb['height'], str(kb))
    page.locator('[data-testid="badge-devkit"]').click()
    settle(page, 200)
    check('the dev kit version opens the Dev kit page', page.locator('[data-testid="devkit-page"]').count() == 1)
    page.keyboard.press('Escape')
    settle(page, 200)
    check('quick links sit behind the Repos button (DIA-17)', page.locator('[data-testid="quick-links"]').count() == 0)
    page.locator('[data-testid="repos-menu"]').click()
    links = page.evaluate("[...document.querySelectorAll('[data-testid=quick-links] [data-link]')].map(e => e.dataset.link)")
    page.locator('[data-testid="repos-menu"]').click()
    check('quick links: get started and every repo', links[:1] == ['start'] and set(links[1:]) == {'foundation', 'engine', 'viewer', 'fw-platform', 'thermo-alarm'}, str(links))
    page.locator('[data-testid="tab-system"]').click()
    settle(page, 1000)
    check('System tab opens the system facet', page.evaluate('location.hash') == '#workspace--system' and page.locator('[data-testid="tab-system"]').get_attribute('aria-selected') == 'true')
    card = node(page, 'mod:fw.drv.sht3x')
    rows = card.locator('[data-row]').evaluate_all('els => els.map(e => e.dataset.row)')
    check('system: modules are rich cards with rows', {'provides', 'requires', 'tests'} <= set(rows), str(rows))
    check('system: nested containers carry the repo version', 'v1.2.0' in node(page, 'box:fw-platform').inner_text()
          and node(page, 'box:fw.drivers').count() == 1 and node(page, 'box:fw-platform').locator('.fx-group-label').count() == 1)
    page.locator('[data-testid="system-legend-toggle"]').click()
    check('system: one left panel, the subject list, no module tree (WI-0061)', page.locator('aside[aria-label="Module tree"]').count() == 0)
    check('system: legend and subject list beside it', page.locator('[data-testid="system-legend"]').count() == 1
          and page.locator('[data-testid="system-subjects"] [data-subject]').count() == 26)
    over = page.evaluate('''() => { const out=[]; document.querySelectorAll('.fx-node .fx-label, .fx-node [data-row]').forEach(el => {
        const n = el.closest('.fx-node'); const r = el.getBoundingClientRect(); const b = n.getBoundingClientRect();
        if (r.right > b.right + 1.5 || r.bottom > b.bottom + 1.5) out.push(n.dataset.nodeId); }); return out; }''')
    check('system: no text overflows a card', not over, ','.join(over[:5]))
    page.screenshot(path=os.path.join(SHOTS, 'desktop-23-system.png'))
    page.locator('[data-testid="system-subjects"] [data-subject="mod:fw.drv.sht3x"]').click()
    settle(page, 500)
    page.locator('[data-testid="open"]').click()
    settle(page, 900)
    check('a system card opens its module', page.evaluate('location.hash').startswith('#fw-drv-sht3x--'), page.evaluate('location.hash'))
    page.locator('[data-testid="tab-work"]').click()
    settle(page, 900)
    check('Work tab opens the work view', page.evaluate('location.hash') == '#workspace--work' and page.locator('[data-testid="tab-work"]').get_attribute('aria-selected') == 'true')
    page.locator('[data-testid="tab-docs"]').click()
    settle(page, 400)
    dp = page.locator('[data-testid="docs-page"]')
    tops = page.evaluate("[...document.querySelectorAll('[data-testid=docs-list] > [data-group]')].map(e => e.dataset.group)")
    check('Docs: the owner\'s tree — workspace groups, repo trees, then Unsorted (DOC-14, WI-0068)', dp.count() == 1
          and tops == ['workspace:development', 'fw-platform:', 'thermo-alarm:', 'foundation:', 'engine:', 'viewer:', 'unsorted:unsorted']
          and page.locator('[data-testid="tab-docs"]').get_attribute('aria-selected') == 'true', str(tops))
    check('docs: one left panel, the docs tree, no module tree (WI-0061)', page.locator('aside[aria-label="Module tree"]').count() == 0)
    lay = page.locator('[data-testid="docs-layout"]')
    check('docs: three panels with two drag handles, the doc in the centre and the diagram at the side', lay.get_attribute('data-panels') == '3' and lay.get_attribute('data-centre') == 'doc'
          and page.locator('[data-slot="centre"] [data-testid="docs-body"]').count() == 1 and page.locator('[data-slot="side"] [data-testid="docs-diagram"]').count() == 1
          and page.locator('[role="separator"][data-testid^="docs-handle"]').count() == 2)
    check('docs: the first doc opens, its own text (not a module doc)', 'Power the board' in page.locator('[data-testid="docs-body"]').inner_text()
          and page.locator('[data-testid="docs-body"]').get_attribute('data-doc-path') == 'core/drivers/sht3x/bringup.md')
    check('docs: Arrange needs the live hub (static build has none)', page.locator('[data-testid="docs-arrange"]').count() == 0)
    folded = page.locator('[data-doc="core/drivers/sht3x/README.md"]').count() == 0
    page.locator('[data-group-key="fw-platform:drivers"]').click()
    settle(page, 150)
    check('docs: groups fold and unfold', folded and page.locator('[data-doc="core/drivers/sht3x/README.md"]').count() == 1)
    page.locator('[data-testid="docs-list"] [data-doc="core/drivers/sht3x/README.md"]').click()
    settle(page, 900)
    dg = page.locator('[data-testid="docs-diagram"]')
    check('a doc renders its README; the diagram beside it is its module\'s', 'Reads temperature and humidity' in page.locator('[data-testid="docs-body"]').inner_text()
          and dg.locator('.react-flow__node').count() > 0 and page.evaluate('location.hash').startswith('#fw-drv-sht3x--'), page.evaluate('location.hash'))
    rg = page.locator('[data-testid="docs-related-box"] [data-testid="related-graph"]')
    kinds = page.evaluate("[...document.querySelectorAll('[data-testid=docs-related-box] [data-testid=related-node]')].map(e => e.dataset.kind)")
    bb = rg.bounding_box() or {'width': 0, 'height': 0}
    check('docs: a local graph of neighbours (DOC-16): doc centred, layer shown, about a dozen nodes, small', rg.count() == 1
          and 'centre' in kinds and 'layer' in kinds and 2 <= len(kinds) <= 12 and bb['width'] <= 281 and bb['height'] <= 201, str((kinds, bb)))
    check('docs graph: dev kit and content nodes are coloured apart (DIA-18)', page.locator('[data-testid="docs-related-box"] [data-origin="devkit"], [data-testid="docs-related-box"] [data-origin="content"]').count() > 0)
    tgt = rg.locator('[data-kind="sibling"], [data-kind="links"], [data-kind="linkedBy"]')
    was = page.locator('[data-testid="docs-body"]').get_attribute('data-doc-path')
    check('docs graph: the fixture doc has a doc neighbour to click', tgt.count() > 0)
    if tgt.count():
        tgt.first.click()
        settle(page, 900)
        check('docs graph: clicking a neighbour opens that doc, centred in the new graph', page.locator('[data-testid="docs-body"]').get_attribute('data-doc-path') != was
              and page.locator('[data-testid="docs-related-box"] [data-kind="centre"]').count() == 1)
    page.locator('[data-testid="docs-search"]').fill('sched')
    settle(page, 150)
    rows = page.evaluate("[...document.querySelectorAll('[data-testid=docs-list] [data-doc]')].map(e => e.dataset.doc)")
    check('docs search filters the tree, opening the groups on the way', rows == ['core/sched/README.md'], str(rows))
    page.locator('[data-testid="docs-search"]').fill('')
    settle(page, 150)
    width = lambda tid: page.locator(f'[data-testid="{tid}"]').bounding_box()['width']
    def pull(tid, dx):
        b = page.locator(f'[data-testid="{tid}"]').bounding_box()
        x, y = b['x'] + b['width'] / 2, b['y'] + b['height'] / 2
        page.mouse.move(x, y); page.mouse.down(); page.mouse.move(x + dx, y, steps=5); page.mouse.up()
        settle(page, 150)
    t0, s0 = width('docs-tree-panel'), width('docs-side-panel')
    pull('docs-handle-tree', 120)
    pull('docs-handle-side', -100)
    t1, s1 = width('docs-tree-panel'), width('docs-side-panel')
    check('docs: dragging the handles resizes the tree and the side panel', 110 <= t1 - t0 <= 130 and 90 <= s1 - s0 <= 110, f'tree {t0}->{t1} side {s0}->{s1}')
    page.locator('[data-testid="docs-handle-tree"]').focus()
    page.keyboard.press('ArrowLeft')
    settle(page, 100)
    check('docs: a handle moves with the arrow keys too', abs(width('docs-tree-panel') - (t1 - 24)) <= 1)
    page.locator('[data-testid="docs-swap"]').click()
    settle(page, 600)
    check('docs: one toggle puts the diagram in the centre and the doc at the side', lay.get_attribute('data-centre') == 'diagram'
          and page.locator('[data-slot="centre"] [data-testid="docs-diagram"]').count() == 1 and page.locator('[data-slot="side"] [data-testid="docs-body"]').count() == 1)
    page.screenshot(path=os.path.join(SHOTS, 'desktop-24b-docs-diagram-centre.png'))
    page.reload()
    wait_ready(page)
    page.locator('[data-testid="tab-docs"]').click()
    settle(page, 500)
    check('docs: the layout is remembered in this browser', page.locator('[data-testid="docs-layout"]').get_attribute('data-centre') == 'diagram'
          and abs(width('docs-tree-panel') - (t1 - 24)) <= 1 and abs(width('docs-side-panel') - s1) <= 1)
    page.locator('[data-testid="docs-swap"]').click()
    settle(page, 400)
    page.screenshot(path=os.path.join(SHOTS, 'desktop-24-docs.png'))
    page.locator('[data-testid="tab-releases"]').click()
    settle(page, 300)
    check('Releases tab: one release at a time, the one in progress first (DIA-20)', page.locator('[data-testid="release-tab"]').count() == 3
          and page.locator('[data-testid="release"]').count() == 1 and page.locator('[data-testid="release"]').get_attribute('data-release') == 'R-0.2.0'
          and page.locator('[data-testid="release-bar"]').count() == 1)
    page.locator('[data-testid="release-tab"][data-release="R-0.3.0"]').click()
    settle(page, 150)
    check('a release tab shows that release', page.locator('[data-testid="release"]').get_attribute('data-release') == 'R-0.3.0'
          and page.locator('[data-testid="release-item"]').count() == 3)
    page.locator('[data-testid="release-tab"][data-release="R-0.2.0"]').click()
    settle(page, 150)
    # WI-0060: grouped by project, newest version first, one line each with a status word, goal, progress and lock
    check('releases: grouped by project, each group named with its badge', page.locator('[data-testid="release-group"]').count() >= 1
          and page.locator('[data-testid="release-group"] [data-origin]').count() >= 1)
    check('releases: versions sorted newest first', page.evaluate("[...document.querySelectorAll('[data-testid=release-tab]')].map(e => e.dataset.release)") == ['R-0.3.0', 'R-0.2.0', 'R-0.1.0'])
    check('releases: status in words (planning / locked / shipped)', page.evaluate("[...document.querySelectorAll('[data-testid=release-tab]')].map(e => e.dataset.word)") == ['planning', 'locked', 'shipped'])
    row = page.locator('[data-testid="release-tab"][data-release="R-0.2.0"]')
    check('releases: a row shows id, title, goal, progress and lock', all(t in row.inner_text() for t in ('R-0.2.0', 'Trustworthy readings', 'Corrupt readings never raise an alarm', '1/5 done'))
          and row.locator('svg[aria-label="scope locked"]').count() == 1
          and page.locator('[data-testid="release-tab"][data-release="R-0.3.0"] svg[aria-label="scope locked"]').count() == 0)
    check('releases: only the open release lists its items', page.locator('[data-testid="release"]').count() == 1 and page.locator('[data-testid="release-item"]').count() == 5)
    page.screenshot(path=os.path.join(SHOTS, 'desktop-25-releases.png'))
    page.locator('[data-testid="tab-devkit"]').click()
    settle(page, 300)
    check('Dev kit tab opens the dev kit page', page.locator('[data-testid="devkit-page"]').count() == 1 and page.locator('[data-testid="tab-devkit"]').get_attribute('aria-selected') == 'true')
    page.keyboard.press('Escape')
    settle(page, 200)
    check('Esc leaves a page back to the canvas', page.locator('[data-testid="devkit-page"]').count() == 0 and page.locator('[data-testid="canvas"]').count() == 1)
    check('closing a page leaves no tab looking selected or focused', page.evaluate("document.activeElement?.getAttribute('role') !== 'tab'"))
    # WI-0044 review: the selected block and its text are never cut at the inspector edge; the map does not cover blocks
    go(page, 'fw-drv-sht3x--runtime')
    node(page, 'crc').click()
    settle(page, 900)
    nb, cb = node(page, 'crc').bounding_box(), page.locator('[data-testid="canvas"]').bounding_box()
    check('a selected block is moved fully into view, not under the inspector', nb['x'] >= cb['x'] and nb['x'] + nb['width'] <= cb['x'] + cb['width'], f'{nb} in {cb}')
    cut = page.evaluate("[...document.querySelectorAll('[data-testid=inspector] pre')].filter(p => p.scrollWidth > p.clientWidth + 1).length")
    check('code blocks in the inspector wrap instead of being cut', page.locator('[data-testid="inspector"] pre').count() >= 1 and cut == 0, str(cut))
    page.keyboard.press('Escape')
    go(page, 'workspace--work')
    off = page.locator('.react-flow__minimap').count() == 0 and page.locator('[data-testid="minimap-toggle"]').count() == 1
    page.locator('[data-testid="minimap-toggle"]').click()
    settle(page, 200)
    zi = page.locator('[aria-label="Zoom in"]').bounding_box()
    tb = page.locator('[data-testid="tool-select"]').locator('xpath=..').bounding_box()
    check('canvas controls do not overlap the sketch tools', zi and tb and zi['y'] >= tb['y'] + tb['height'], f'{zi} {tb}')
    check('the overview map is off on a small canvas and one click shows it', off and page.locator('.react-flow__minimap').count() == 1)
    ctx.close()

    ctx = browser.new_context(**PHONE)
    page = ctx.new_page()
    attach(page, 'checks-primary-phone')
    page.goto(URL + '#workspace--system')
    wait_ready(page)
    check('phone: primary bar in one row, page does not scroll sideways', page.locator('[data-testid="primary-bar"]').bounding_box()['height'] <= 52
          and page.evaluate('document.scrollingElement.scrollWidth') <= 390, str(page.locator('[data-testid="primary-bar"]').bounding_box()))
    page.locator('[data-testid="tab-releases"]').tap()
    settle(page, 300)
    check('phone: releases rows fit the screen, no sideways scroll', page.locator('[data-testid="release-tab"]').count() == 3
          and page.evaluate('document.scrollingElement.scrollWidth') <= 390
          and page.evaluate("[...document.querySelectorAll('[data-testid=release-tab]')].every(e => e.getBoundingClientRect().right <= 390 && e.getBoundingClientRect().height >= 44)"), str(page.evaluate("[document.scrollingElement.scrollWidth, ...[...document.querySelectorAll('[data-testid=release-tab]')].map(e => { const b = e.getBoundingClientRect(); return [Math.round(b.right), Math.round(b.height)]; })]")))
    page.screenshot(path=os.path.join(SHOTS, 'phone-releases.png'))
    page.goto(URL + '#workspace--system')
    wait_ready(page)
    pb = page.locator('[data-testid="primary-bar"]').bounding_box()
    check('phone: the dev kit version shows on the Dev kit tab', '0.4.0' in page.locator('[data-testid="tab-devkit"] [data-testid="kit-version"]').inner_text())
    check('phone: page tabs are a bottom tab bar', pb and abs(pb['y'] + pb['height'] - 844) <= 1 and page.locator('[data-testid="primary-bar"] [role=tab]').count() == 5, str(pb))
    page.locator('[data-testid="menu"]').tap()
    settle(page, 500)
    check('phone: the status cluster and repo links sit in the menu', page.locator('[data-testid="drawer"] [data-testid="badge-tests"]').count() == 1
          and page.locator('[data-testid="drawer"] [data-testid="quick-links"] [data-link]').count() >= 6)
    page.keyboard.press('Escape')
    settle(page, 400)
    check('phone: system subjects start folded', page.locator('[data-testid="system-aside"]').get_attribute('data-open') == '0')
    folded = page.locator('[data-testid="sketch-open"]').count() == 1 and page.locator('[data-testid="tool-note"]').count() == 0
    page.locator('[data-testid="sketch-open"]').tap()
    settle(page, 200)
    check('phone: sketch tools fold behind one button', folded and page.locator('[data-testid="tool-note"]').count() == 1)
    page.locator('[data-testid="tool-select"]').tap()
    page.screenshot(path=os.path.join(SHOTS, 'phone-16-system.png'))
    page.locator('[data-testid="tab-docs"]').tap()
    settle(page, 400)
    lay = page.locator('[data-testid="docs-layout"]')
    check('phone: docs show one panel at a time, the tree in a drawer', lay.get_attribute('data-panels') == '1' and page.locator('[data-testid="docs-body"]').count() == 1
          and page.locator('[data-testid="docs-diagram"]').count() == 0 and page.locator('[data-testid="docs-drawer"]').count() == 0
          and page.locator('[role="separator"]').count() == 0)
    page.locator('[data-testid="docs-contents"]').tap()
    settle(page, 400)
    dr = page.locator('[data-testid="docs-drawer"]')
    check('phone: Contents opens the docs tree as a drawer', dr.count() == 1 and dr.locator('[data-testid="docs-search"]').count() == 1)
    page.screenshot(path=os.path.join(SHOTS, 'phone-17b-docs-drawer.png'))
    dr.locator('[data-doc="projects/thermo-alarm/README.md"]').tap()
    settle(page, 500)
    check('phone: picking a doc closes the drawer and shows it', page.locator('[data-testid="docs-drawer"]').count() == 0
          and 'samples an SHT3x' in page.locator('[data-testid="docs-body"]').inner_text())
    page.screenshot(path=os.path.join(SHOTS, 'phone-17-docs.png'))
    check('phone: the graph is behind a Related button, not on the page', page.locator('[data-testid="docs-related-box"]').count() == 0)
    page.locator('[data-testid="docs-related"]').tap()
    settle(page, 300)
    sh = page.locator('[data-testid="docs-related-sheet"]')
    sb = sh.locator('[data-testid="related-graph"]').bounding_box() or {'width': 0}
    vw = page.viewport_size['width']
    check('phone: Related opens the graph full-width', sh.count() == 1 and sb['width'] >= vw - 30, str((sb, vw)))
    page.screenshot(path=os.path.join(SHOTS, 'phone-17c-docs-related.png'))
    sh.locator('button[aria-label="Close"]').tap()
    settle(page, 200)
    page.locator('[data-testid="docs-view-diagram"]').tap()
    settle(page, 900)
    check('phone: the Diagram tab swaps the one panel to the doc\'s diagram', page.locator('[data-testid="docs-diagram"] .react-flow__node').count() > 0
          and page.locator('[data-testid="docs-body"]').count() == 0)
    page.locator('[data-testid="docs-view-doc"]').tap()
    settle(page, 200)
    page.evaluate("location.hash = 'fw-drv-sht3x--runtime'")
    settle(page, 900)
    h1 = page.locator('[data-testid="module-header"] h1')
    check('phone: the module title wraps instead of being cut', h1.evaluate('e => e.scrollHeight <= e.clientHeight + 1') and h1.bounding_box()['height'] > 20, str(h1.bounding_box()))
    crumbs = page.evaluate("[...document.querySelectorAll('header nav[aria-label=\"Module path\"] button')].map(b => Math.round(b.getBoundingClientRect().width))")
    check('phone: breadcrumb items keep their width (nothing drawn over them)', crumbs and min(crumbs) >= 40, str(crumbs))
    ctx.close()

    # ---------------- WI-0043: live agent status (against the fake engine) ----------------
    if os.path.exists(os.path.join(LIVE_DIST, 'index.html')):
        srv, base = fake_engine()
        ctx = browser.new_context(**DESK)
        page = ctx.new_page()
        page.on('pageerror', lambda e: errors.append(f'checks-agents: pageerror {e}'))
        page.goto(base + '#workspace--overview')
        wait_ready(page)
        settle(page, 600)
        b = page.locator('[data-testid="badge-agents"]')
        check('Agents badge counts running agents and flags quiet ones', b.count() == 1 and '1' in b.inner_text() and 'quiet' in b.inner_text(), b.inner_text() if b.count() else 'none')
        b.click()
        settle(page, 300)
        ap = page.locator('[data-testid="agents-panel"]')
        states = page.evaluate("[...document.querySelectorAll('[data-testid=agent]')].map(e => e.dataset.state)")
        groups = page.evaluate("[...document.querySelectorAll('[data-testid=agents-group]')].map(g => g.dataset.role + ':' + [...g.querySelectorAll('[data-testid=agents-topic]')].map(t => t.dataset.topic + '=' + [...t.querySelectorAll('[data-testid=agent]')].map(a => a.dataset.agent).join('+')).join(','))")
        check('Agents panel groups agents by role, then topic (WI-0051)', groups == ['builder:hub=viewer+engine-worker,scheduler=fw-worker', 'director:-=director'], str(groups))
        check('Agents panel: each agent with role, item, release, doing, last report, state', sorted(states) == ['done', 'running', 'running', 'waiting'] and states[0] == 'running'
              and 'WI-0006' in ap.locator('[data-agent="viewer"] [data-testid="agent-item"]').inner_text() and 'R-0.2.0' in ap.inner_text()
              and 'builder' in ap.inner_text() and 'last report' in ap.inner_text() and ap.locator('[data-stale="1"]').count() == 1, str(states))
        check('Agents panel shows the release being worked on and its progress', ap.locator('[data-testid="agents-release"][data-release="R-0.2.0"]').count() == 1 and '1/5' in ap.inner_text())
        pres = {k: ap.locator(f'[data-agent="{k}"] [data-testid="agent-presence"]') for k in ('viewer', 'fw-worker')}
        check('Agents panel: online agents show a dot and what they are working on, offline ones when last seen (WI-0053)',
              pres['viewer'].get_attribute('data-online') == '1' and 'working: style the activity list' in pres['viewer'].inner_text()
              and pres['fw-worker'].get_attribute('data-online') == '0' and 'last seen' in pres['fw-worker'].inner_text(),
              f"{pres['viewer'].inner_text()} | {pres['fw-worker'].inner_text()}")
        act = ap.locator('[data-agent="viewer"] [data-testid="agent-activity"]')
        kinds = act.locator('li').evaluate_all('els => els.map(e => e.dataset.kind)')
        check('activity feed: newest first, the last 3 until unfolded, with kind icons', kinds == ['step', 'step', 'run'] and act.locator('li svg').count() == 3, str(kinds))
        act.locator('[data-testid="agent-activity-more"]').click()
        settle(page, 150)
        check('activity feed unfolds to every entry', act.locator('li').count() == 5 and 'read the agents feed spec' in act.locator('li').last.inner_text())
        page.wait_for_timeout(1800)
        check('the feed updates live over SSE', 'pushed over SSE' in ap.locator('[data-agent="viewer"] [data-testid="agent-doing"]').inner_text())
        page.screenshot(path=os.path.join(SHOTS, 'desktop-26-agents.png'))
        ap.locator('[data-agent="viewer"] [data-testid="agent-item"]').click()
        settle(page, 900)
        check('an agent jumps to its work item', 'Viewer: approve changed blocks' in page.locator('[data-testid="inspector-title"]').inner_text())
        page.locator('[data-testid="progress"]').click()
        settle(page, 300)
        lv = page.locator('[data-testid="progress-panel"] [data-item="WI-0006"] [data-testid="progress-live"]')
        check('progress blocks show what the agent on them is doing now, live (WI-0058)', lv.count() == 1 and 'now:' in lv.inner_text(), lv.inner_text() if lv.count() else 'none')
        page.screenshot(path=os.path.join(SHOTS, 'desktop-35-release-progress.png'))
        wide = page.evaluate("[...document.querySelectorAll('[data-testid=progress-release]')].filter(e => e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > document.querySelector('[data-testid=progress-panel]').getBoundingClientRect().right).length")
        check('progress groups fit the panel (long questions wrap)', wide == 0, str(wide))
        page.locator('[data-testid="progress-panel"] [aria-label="Close"]').click()
        ctx.close()

        # WI-0068: arrange the docs tree from the hub; every change goes to the engine (SPEC §5.4)
        ctx = browser.new_context(**DESK)
        page = ctx.new_page()
        page.on('pageerror', lambda e: errors.append(f'checks-docs-arrange: pageerror {e}'))
        page.goto(base + '#workspace--overview')
        wait_ready(page)
        page.locator('[data-testid="tab-docs"]').click()
        settle(page, 500)
        page.locator('[data-testid="docs-arrange"]').click()
        settle(page, 150)
        check('Arrange mode: groups get new, rename and remove; a New group button', page.locator('[data-testid="docs-tree"]').get_attribute('data-edit') == '1'
              and page.locator('[data-testid="docs-group-rename"]').count() >= 3 and page.locator('[data-testid="docs-new-group"]').count() == 1
              and page.locator('[data-group="unsorted:unsorted"] [data-testid="docs-group-rename"]').count() == 0)
        page.locator('[data-testid="docs-new-group"]').click()
        page.locator('[data-testid="docs-name"]').fill('Guides')
        page.keyboard.press('Enter')
        settle(page, 400)
        posts = DOCS_LIVE['posts']
        check('New group is written by the engine and shows, open, at the top', posts[-1:] == [{'op': 'create', 'tree': 'workspace', 'title': 'Guides', 'index': 0}]
              and page.evaluate("document.querySelector('[data-testid=docs-list] > [data-group]').dataset.group") == 'workspace:guides', str(posts[-1:]))
        page.locator('[data-group="workspace:development"] [data-testid="docs-group-rename"]').first.click()
        page.locator('[data-testid="docs-name"]').fill('Dev work')
        page.keyboard.press('Enter')
        settle(page, 400)
        check('Rename keeps the group\'s id and shows the new title', posts[-1:] == [{'op': 'rename', 'tree': 'workspace', 'group': 'development', 'title': 'Dev work'}]
              and 'Dev work' in page.locator('[data-group="workspace:development"] [data-testid="docs-group"]').first.inner_text(), str(posts[-1:]))
        n0 = len(posts)
        page.locator('[data-doc="projects/thermo-alarm/README.md"]').drag_to(page.locator('[data-group="workspace:guides"] [data-testid="docs-group"]'))
        settle(page, 500)
        check('dragging a doc onto a group places it there, then takes it out of the tree it left', posts[n0:] == [
              {'op': 'move', 'tree': 'workspace', 'doc': 'projects/thermo-alarm/README.md', 'parent': 'guides'},
              {'op': 'remove', 'tree': 'thermo-alarm', 'doc': 'projects/thermo-alarm/README.md'}]
              and page.locator('[data-group="workspace:guides"] [data-doc="projects/thermo-alarm/README.md"]').count() == 1, str(posts[n0:]))
        page.screenshot(path=os.path.join(SHOTS, 'desktop-24c-docs-arrange.png'))
        n0 = len(posts)
        page.locator('[data-group="workspace:guides"] [data-doc="projects/thermo-alarm/README.md"]').drag_to(page.locator('[data-group="unsorted:unsorted"] [data-testid="docs-group"]'))
        settle(page, 500)
        check('dropping a doc on Unsorted takes it out of the tree', posts[n0:] == [{'op': 'remove', 'tree': 'workspace', 'doc': 'projects/thermo-alarm/README.md'}]
              and page.locator('[data-group="unsorted:unsorted"] [data-doc="projects/thermo-alarm/README.md"]').count() == 1, str(posts[n0:]))
        page.locator('[data-testid="docs-arrange"]').click()
        settle(page, 150)
        check('Done leaves Arrange mode', page.locator('[data-testid="docs-group-rename"]').count() == 0 and page.locator('[data-testid="docs-tree"]').get_attribute('data-edit') == '0')
        ctx.close()
        DOCS_LIVE.update(docs=None, posts=[])

        # WI-0018: chat with the agents (fresh page, fresh thread)
        chat_reset()
        ctx = browser.new_context(**DESK)
        page = ctx.new_page()
        page.on('pageerror', lambda e: errors.append(f'checks-chat: pageerror {e}'))
        page.goto(base + '#workspace--overview')
        wait_ready(page)
        cb = page.locator('[data-testid="badge-chat"]')
        check('Chat badge shows unread messages from agents', cb.count() == 1 and 'new' in cb.inner_text(), cb.inner_text() if cb.count() else 'none')
        cb.click()
        settle(page, 400)
        cp = page.locator('[data-testid="chat-panel"]')
        froms = page.evaluate("[...document.querySelectorAll('[data-testid=chat-msg]')].map(e => e.dataset.from)")
        check('Chat panel opens the director thread with its messages', cp.count() == 1 and froms[:2] == ['human', 'agent']
              and cp.locator('[data-thread="director"][aria-current="true"]').count() == 1 and cp.locator('[data-testid=chat-msg] strong').count() >= 1, str(froms))
        cpres = cp.locator('[data-testid="chat-presence"]')
        check('chat header: the director is online and says what it is working on (WI-0053)', cpres.get_attribute('data-online') == '1'
              and 'working: review the hub layout screenshots' in cpres.inner_text(), cpres.inner_text())
        kinds = page.evaluate("[...document.querySelectorAll('[data-testid=chat-work]')].map(e => e.dataset.kind)")
        check('asks and open questions show in the same place', 'ask' in kinds and 'question' in kinds, str(kinds))
        check('opening a thread marks it read', CHAT['reads'] >= 1 and cp.locator('[data-testid="chat-unread"]').count() == 0)
        page.wait_for_timeout(1800)
        check('a reply arrives live over SSE', 'pushed reply over SSE' in cp.locator('[data-testid="chat-lines"]').inner_text())
        page.locator('[data-testid="chat-input"]').fill('How far is the CRC item?')
        page.locator('[data-testid="chat-item"]').select_option('WI-0001')
        page.locator('[data-testid="chat-input"]').press('Enter')
        settle(page, 400)
        check('the owner writes to an agent, about a work item', CHAT['posts'] == [{'text': 'How far is the CRC item?', 'item': 'WI-0001'}]
              and page.locator('[data-testid="chat-msg"][data-from="human"]').count() == 2)
        page.screenshot(path=os.path.join(SHOTS, 'desktop-29-chat.png'))
        # WI-0048: bubbles, timestamps, item chips; paste, drop and attach files, preview, send, show
        geo = page.evaluate('''() => [...document.querySelectorAll('[data-testid=chat-msg]')].map(e => {
            const b = e.querySelector('.rounded-2xl').getBoundingClientRect(); return { from: e.dataset.from, l: b.left, r: b.right,
              t: !!e.querySelector('[data-testid=chat-time]') && e.querySelector('[data-testid=chat-time]').textContent.length >= 4 }; })''')
        lane = page.locator('[data-testid="chat-lines"]').bounding_box()
        own = [g for g in geo if g['from'] == 'human']; ag = [g for g in geo if g['from'] == 'agent']
        check('chat: owner bubbles on the right, agent bubbles on the left, each with a timestamp (WI-0048)',
              own and ag and all(g['t'] for g in geo) and min(g['r'] for g in own) > lane['x'] + lane['width'] - 60 and max(g['l'] for g in ag) < lane['x'] + 60, str(geo[:3]))
        chip = cp.locator('[data-testid="chat-msg"][data-from="agent"] [data-testid="chat-item-chip"][data-item="WI-0001"]')
        check('chat: a linked work item is a raised chip with its status in words', chip.count() == 1 and 'fx-click' in chip.get_attribute('class') and len(chip.inner_text()) > 10, chip.inner_text() if chip.count() else 'none')
        page.evaluate('''async () => { const c = document.createElement('canvas'); c.width = 40; c.height = 30; const g = c.getContext('2d'); g.fillStyle = '#5eead4'; g.fillRect(0, 0, 40, 30);
            const blob = await new Promise(r => c.toBlob(r, 'image/png')); const dt = new DataTransfer(); dt.items.add(new File([blob], 'shot.png', { type: 'image/png' }));
            document.querySelector('[data-testid=chat-input]').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); }''')
        settle(page, 300)
        page.evaluate('''async () => { const dt = new DataTransfer(); dt.items.add(new File(['a,b\\n1,2\\n'], 'data.csv', { type: 'text/csv' }));
            const p = document.querySelector('[data-testid=chat-panel]');
            p.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }));
            await new Promise(r => setTimeout(r, 120)); window.__dropShown = !!document.querySelector('[data-testid=chat-drop]');
            p.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); }''')
        settle(page, 300)
        page.locator('[data-testid="chat-file-input"]').set_input_files(files=[{'name': 'notes.txt', 'mimeType': 'text/plain', 'buffer': b'hello notes'}])
        settle(page, 300)
        pend = page.evaluate("[...document.querySelectorAll('[data-testid=chat-pending-file]')].map(e => e.dataset.image)")
        check('chat: paste, drop and the paperclip each add a file, previewed before sending', pend == ['1', '0', '0'] and page.locator('[data-testid="chat-pending"] img').count() == 1, str(pend))
        page.locator('[data-testid="chat-pending-remove"]').nth(2).click()
        settle(page, 150)
        check('chat: a pending file can be removed before sending', page.locator('[data-testid="chat-pending-file"]').count() == 2)
        page.screenshot(path=os.path.join(SHOTS, 'desktop-29b-chat-pending.png'))
        n_posts = len(CHAT['posts'])
        page.locator('[data-testid="chat-send"]').click()
        settle(page, 700)
        sent = CHAT['posts'][n_posts] if len(CHAT['posts']) > n_posts else {}
        atts = sent.get('attachments') or []
        check('chat: a message with no text sends its files as data URLs', sent.get('text') == '' and [a['name'] for a in atts] == ['shot.png', 'data.csv']
              and all(a['data'].startswith('data:') for a in atts) and page.locator('[data-testid="chat-pending-file"]').count() == 0, str([a.get('name') for a in atts]))
        img = cp.locator('[data-testid="chat-image"] img').last
        page.wait_for_timeout(300)
        loaded = img.count() and img.evaluate('i => i.complete && i.naturalWidth === 40')
        fl = cp.locator('[data-testid="chat-file"]').last
        check('chat: an image shows inline, any other file is a download chip', bool(loaded) and fl.count() == 1 and fl.get_attribute('download') == 'data.csv'
              and re.search(r'/api/chat/director/files/\d+-2\.bin$', fl.get_attribute('href') or ''), f"img {loaded}, file {fl.get_attribute('href') if fl.count() else 'none'}")
        check('chat: dragging files over the panel shows the drop zone', page.evaluate('window.__dropShown') is True)
        page.screenshot(path=os.path.join(SHOTS, 'desktop-29c-chat-files.png'))
        page.locator('[data-testid="chat-input"]').fill('Discard both words, I think — but')
        page.locator('[data-testid="chat-work"][data-kind="question"]').first.click()
        settle(page, 900)
        away = page.locator('[data-testid="chat-panel"]').count() == 0 and page.evaluate('location.hash') == '#workspace--work'
        page.locator('[data-testid="back"]').click()
        settle(page, 700)
        check('back from a question returns to the chat with the half-written answer (WI-0065)', away and page.locator('[data-testid="chat-panel"]').count() == 1
              and page.locator('[data-testid="chat-input"]').input_value() == 'Discard both words, I think — but')
        page.locator('[data-testid="chat-input"]').fill('')
        page.keyboard.press('Escape')
        settle(page, 200)
        check('Esc closes the chat', page.locator('[data-testid="chat-panel"]').count() == 0)
        page.evaluate('document.activeElement && document.activeElement.blur()')
        page.keyboard.press('c')
        settle(page, 300)
        opened = page.locator('[data-testid="chat-panel"]').count() == 1
        page.evaluate('document.activeElement && document.activeElement.blur()')
        page.keyboard.press('c')
        settle(page, 300)
        check('c opens and closes the director chat', opened and page.locator('[data-testid="chat-panel"]').count() == 0)
        ctx.close()

        # WI-0045: Needs you — desktop: ranked list grouped by topic, each row opens its source
        ctx = browser.new_context(**DESK)
        page = ctx.new_page()
        page.on('pageerror', lambda e: errors.append(f'checks-attention: pageerror {e}'))
        page.goto(base + '#workspace--overview')
        wait_ready(page)
        ab = page.locator('[data-testid="top-bar"] [data-testid="badge-attention"]')
        check('Needs you: the top bar shows how many things wait on the owner (WI-0045)', ab.count() == 1 and ab.locator('[data-testid="attention-count"]').inner_text() == '5', ab.inner_text() if ab.count() else 'none')
        page.keyboard.press('i')
        settle(page, 300)
        apn = page.locator('[data-testid="attention-panel"]')
        topics = page.evaluate("[...document.querySelectorAll('[data-testid=attention-group]')].map(e => e.dataset.topic)")
        rows = apn.locator('[data-testid="attention-row"]')
        check('Needs you: i opens the ranked list on desktop, grouped by topic, rows raised with their kind in words', apn.get_attribute('data-mode') == 'list'
              and topics == ['sensor-reads', 'hub', 'general'] and rows.count() == 5 and 'fx-click' in rows.first.get_attribute('class') and 'question' in rows.first.inner_text(), str(topics))
        page.screenshot(path=os.path.join(SHOTS, 'desktop-36-attention.png'))
        apn.locator('[data-testid="attention-row"][data-kind="review"]').click()
        settle(page, 900)
        check('Needs you: a row opens its source (the review item)', page.locator('[data-testid="attention-panel"]').count() == 0
              and 'sensor-fault' in page.locator('[data-testid="inspector-title"]').inner_text().lower())
        page.keyboard.press('i')
        settle(page, 300)
        page.locator('[data-testid="attention-row"][data-kind="chat"]').click()
        settle(page, 400)
        check('Needs you: a chat row opens that chat thread', page.locator('[data-testid="chat-panel"] [data-thread="director"][aria-current="true"]').count() == 1)
        # WRK-20 (WI-0064): a chat message shows the items made from it; the item shows where it came from and links back
        made = page.locator('[data-testid="chat-msg"][data-from="human"] [data-testid="made-items"][data-source="chat:director#1"] [data-testid="chat-item-chip"][data-item="WI-0003"]')
        check('chat: an owner message shows the items made from it as status chips (WRK-20)', made.count() == 1 and 'review' in made.inner_text().lower(), made.inner_text() if made.count() else 'none')
        page.locator('[data-testid="chat-panel"] button[aria-label="Close"]').click()
        settle(page, 200)
        page.keyboard.press('i')
        settle(page, 300)
        page.locator('[data-testid="attention-row"][data-kind="review"]').click()
        settle(page, 900)
        src = page.locator('[data-testid="item-from"] [data-testid="item-source"][data-source="chat:director#1"]')
        check('a work item shows `from:` its source (WRK-20)', src.count() == 1, page.locator('[data-testid="inspector-title"]').inner_text() if page.locator('[data-testid="inspector-title"]').count() else 'no popup')
        if src.count(): src.click()
        settle(page, 400)
        check('the item\'s source links back to its chat thread (WRK-20)', page.locator('[data-testid="chat-panel"] [data-thread="director"][aria-current="true"]').count() == 1)
        ctx.close()

        # WI-0045: phone first — one card at a time, big answer buttons (recommended first), Skip, Details
        THREAD_POSTS.clear(); chat_reset()
        ctx = browser.new_context(**PHONE)
        page = ctx.new_page()
        page.on('pageerror', lambda e: errors.append(f'checks-attention-phone: pageerror {e}'))
        page.goto(base + '#workspace--overview')
        wait_ready(page)
        page.locator('header [data-testid="badge-attention"]').tap()
        settle(page, 400)
        apn = page.locator('[data-testid="attention-panel"]')
        box = apn.bounding_box()
        card = apn.locator('[data-testid="attention-card"]')
        opts = card.locator('[data-testid="attention-option"]')
        labels = [opts.nth(i).inner_text() for i in range(opts.count())]
        check('phone: Needs you is a full-screen card of the top question, its options recommended first', apn.get_attribute('data-mode') == 'cards'
              and box['width'] >= 389 and box['height'] >= 843 and card.get_attribute('data-kind') == 'question' and 'CRC failure' in card.locator('[data-testid="attention-question"]').inner_text()
              and 'WI-0001' in card.locator('[data-testid="attention-context"]').inner_text() and labels[:1] and labels[0].startswith('Return a partial')
              and opts.first.get_attribute('data-recommended') == '1', str(labels))
        small = page.evaluate('''() => [...document.querySelectorAll('[data-testid=attention-card] button')].filter(b => { const r = b.getBoundingClientRect(); return r.height < 44; }).map(b => b.innerText)''')
        check('phone: every card button is at least 44 px tall', not small, str(small))
        page.screenshot(path=os.path.join(SHOTS, 'phone-36-attention-card.png'))
        opts.first.tap()
        settle(page, 500)
        check('phone: an option answers the question on its item thread, and the next card shows', THREAD_POSTS == [{'from': 'human', 'kind': 'answer', 'text': 'Return a partial reading', 'answers': 2, 'item': 'WI-0001'}]
              and card.get_attribute('data-kind') == 'decision' and '2 of 5' in card.locator('[data-testid="attention-pos"]').inner_text(), str(THREAD_POSTS))
        card.locator('[data-testid="attention-skip"]').tap()
        settle(page, 300)
        skipped_to = card.get_attribute('data-kind')
        check('phone: Skip shows the next card and keeps the skipped one for later', skipped_to == 'review' and card.locator('[data-testid="attention-open"]').count() == 1, skipped_to)
        for _ in range(3):
            card.locator('[data-testid="attention-skip"]').tap(); settle(page, 200)
        n0 = len(CHAT['posts'])
        check('phone: skipped cards come back at the end', card.get_attribute('data-kind') == 'decision')
        card.locator('[data-testid="attention-option"]').first.tap()
        settle(page, 500)
        check('phone: a decision has no answer API, so its answer goes to the director chat', len(CHAT['posts']) == n0 + 1
              and CHAT['posts'][-1] == {'text': 'WI-0010 decision #0: Confirm', 'item': 'WI-0010'}, str(CHAT['posts'][-1:]))
        card.locator('[data-testid="attention-details"]').tap()
        settle(page, 900)
        check('phone: Details opens the source', page.locator('[data-testid="attention-panel"]').count() == 0 and page.evaluate('location.hash') == '#workspace--work')
        ctx.close()

        # WI-0046: the review backlog page — unseen items, modules, docs; each opens its source; mark seen
        backlog_reset()
        ctx = browser.new_context(**DESK)
        page = ctx.new_page()
        page.on('pageerror', lambda e: errors.append(f'checks-backlog: pageerror {e}'))
        page.goto(base + '#workspace--overview')
        wait_ready(page)
        page.locator('[data-testid="tab-backlog"]').click()
        settle(page, 500)
        bp = page.locator('[data-testid="backlog-page"]')
        kinds = page.evaluate("[...document.querySelectorAll('[data-testid=backlog-group]')].map(e => e.dataset.kind)")
        mod = bp.locator('[data-testid="backlog-row"][data-kind="module"]')
        check('Review page: unseen items, then modules, then docs, new or changed in words (WI-0046)', bp.count() == 1 and kinds == ['item', 'module', 'doc']
              and 'changed' in mod.inner_text() and mod.locator('[data-testid="backlog-file"]').count() == 3 and '+1 more files' in mod.inner_text(), str(kinds))
        page.screenshot(path=os.path.join(SHOTS, 'desktop-37-backlog.png'))
        mod.locator('[data-testid="backlog-file"]').first.click()
        settle(page, 400)
        cv = page.locator('[data-testid="code-view"]')
        check('Review page: a changed file opens in the code view of its module', cv.count() == 1 and 'src/sht3x.c' in cv.inner_text() and 'fw.drv.sht3x' in cv.inner_text(), cv.inner_text()[:80] if cv.count() else 'none')
        page.keyboard.press('Escape')
        settle(page, 200)
        mod.locator('[data-testid="backlog-facet"]').click()
        settle(page, 900)
        check('Review page: a facet link opens that facet', page.evaluate('location.hash') == '#fw-drv-sht3x--runtime', page.evaluate('location.hash'))
        page.keyboard.press('g'); page.keyboard.press('b')
        settle(page, 500)
        bp = page.locator('[data-testid="backlog-page"]')
        bp.locator('[data-testid="backlog-row"][data-kind="item"] [data-testid="backlog-seen"]').click()
        settle(page, 500)
        check('Review page: g b opens it; mark seen per row posts that entry and drops it', bp.count() == 1 and BACKLOG['seen'][-1:] == [{'items': ['WI-0002']}]
              and bp.locator('[data-testid="backlog-row"]').count() == 2, str(BACKLOG['seen']))
        bp.locator('[data-testid="backlog-seen-all"]').click()
        settle(page, 500)
        check('Review page: mark all seen posts all and empties the list', BACKLOG['seen'][-1:] == [{'all': True}] and bp.locator('[data-testid="backlog-empty"]').count() == 1)
        ctx.close()

        # WI-0047, WI-0055: the analysis page per release and per item; usage beside the director chat
        ctx = browser.new_context(**DESK)
        page = ctx.new_page()
        page.on('pageerror', lambda e: errors.append(f'checks-analysis: pageerror {e}'))
        page.goto(base + '#workspace--overview')
        wait_ready(page)
        page.locator('[data-testid="tab-analysis"]').click()
        settle(page, 500)
        an = page.locator('[data-testid="analysis-page"]')
        rel = an.locator('[data-testid="analysis-release"]')
        split = rel.locator('[data-testid="usage-split"]')
        cells = split.locator('tr[data-row="director"] td').all_inner_texts() if split.count() else []
        check('Analysis: the release in progress shows tokens in, out and cache split director vs agents, and its cost (WI-0047)', rel.get_attribute('data-release') == 'R-0.2.0'
              and cells[1:] == ['25.0k', '9.0k', '100.0k', '610.0k', '$3.00 + unpriced'] and split.locator('tr[data-row="agents"]').count() == 1, str(cells))
        rows = {r.get_attribute('data-item'): r.inner_text() for r in rel.locator('[data-testid="analysis-release-item"]').all()}
        check('Analysis: each item of the release with its cost; "unpriced" when no rate is known', '$9.50' in rows.get('WI-0001', '') and 'unpriced' in rows.get('WI-0006', '')
              and 'no usage' in rows.get('WI-0002', '') and an.locator('[data-testid="usage-unpriced"]').count() == 1, str(rows))
        page.screenshot(path=os.path.join(SHOTS, 'desktop-38-analysis-release.png'))
        rel.locator('[data-testid="analysis-release-item"][data-item="WI-0001"]').click()
        settle(page, 400)
        it = an.locator('[data-testid="analysis-item"]')
        lanes = page.evaluate("[...document.querySelectorAll('[data-testid=usage-timeline] [data-lane]')].map(e => e.dataset.lane)")
        check('Analysis: a work item shows its split and a timeline of who worked on it', it.get_attribute('data-item') == 'WI-0001'
              and it.locator('tr[data-row="total"] [data-testid="usage-cost"]').inner_text() == '$9.50' and 'fw-worker' in lanes and 'orchestrator' in lanes, str(lanes))
        page.screenshot(path=os.path.join(SHOTS, 'desktop-39-analysis-item.png'))
        page.locator('[data-testid="badge-chat"]').click()
        settle(page, 500)
        cu = page.locator('[data-testid="chat-panel"] [data-testid="chat-usage"]')
        check('chat: a compact usage summary sits beside the director chat (WI-0055)', cu.count() == 1 and '120.0k in' in cu.inner_text() and '$12.50 + unpriced' in cu.inner_text()
              and any(q.startswith('from=') for q in USAGE_Q), cu.inner_text() if cu.count() else 'none')
        cu.click()
        settle(page, 400)
        check('chat: the usage summary opens the Analysis page', page.locator('[data-testid="analysis-page"]').count() == 1 and page.locator('[data-testid="chat-panel"]').count() == 0)
        ctx.close()

        # owner 2026-12-20 "major layout issue": with the live agents and chat badges the bars must still fit
        bad = []
        for w, h in ((1440, 900), (1280, 800), (1024, 768), (900, 700)):
            ctx = browser.new_context(viewport={'width': w, 'height': h})
            page = ctx.new_page()
            page.goto(base + '#fw-drv-sht3x--runtime')
            wait_ready(page)
            settle(page, 400)
            bad += [f'{w}: {x}' for x in page.evaluate('''() => { const out = []; for (const sel of ['[data-testid=top-bar]', 'header']) {
                const e = document.querySelector(sel); const r = e.getBoundingClientRect();
                if (e.scrollWidth > e.clientWidth + 1) out.push(sel + ' scrolls ' + e.scrollWidth);
                for (const k of e.querySelectorAll('button, [data-testid]')) { const q = k.getBoundingClientRect(); if (q.width && (q.right > r.right + 1 || q.left < r.left - 1)) { out.push(sel + ' > ' + (k.dataset.testid || k.textContent.slice(0, 20))); break; } } }
                if (document.scrollingElement.scrollWidth > innerWidth) out.push('page scrolls sideways');
                return out; }''')]
            if w == 1280:
                page.screenshot(path=os.path.join(SHOTS, 'desktop-30-live-bars-1280.png'))
            ctx.close()
        check('live: primary bar and context bar fit at 1440, 1280, 1024 and 900 px', not bad, '; '.join(bad[:4]))

        # owner bug 2026-12-20: "flickering, seems like reload, when I type" — live model refreshes while typing
        SSE['mode'] = 'storm'; SSE['model_gets'] = 0
        ctx = browser.new_context(**DESK)
        page = ctx.new_page()
        page.on('pageerror', lambda e: errors.append(f'checks-typing: pageerror {e}'))
        page.goto(base + '#fw-drv-sht3x--runtime')
        wait_ready(page)
        page.evaluate('''() => { window.__mark = 1; window.__minOpacity = 1; window.__canvas = document.querySelector('[data-testid=canvas]');
            const tick = () => { const l = document.querySelector('[data-testid=canvas-layer]');
              window.__minOpacity = Math.min(window.__minOpacity, l ? +getComputedStyle(l).opacity : 0); requestAnimationFrame(tick); }; tick(); }''')
        vp0 = page.evaluate("document.querySelector('.react-flow__viewport').style.transform")
        page.locator('[data-testid="badge-chat"]').click()
        settle(page, 300)
        page.evaluate("window.__ta = document.querySelector('[data-testid=chat-input]')")
        msg = 'Please split the CRC check per word and keep the retry count at three. '
        page.locator('[data-testid="chat-input"]').press_sequentially(msg * 2, delay=25)
        settle(page, 600)
        same = page.evaluate('''() => window.__mark === 1 && window.__ta === document.querySelector('[data-testid=chat-input]')
            && window.__canvas === document.querySelector('[data-testid=canvas]')''')
        check('typing in chat during live model refreshes: no reload, no remount, text kept', SSE['model_gets'] >= 3 and same
              and page.locator('[data-testid="chat-input"]').input_value() == msg * 2, f"model gets {SSE['model_gets']}, same={same}")
        check('a live refresh of the same view never hides or re-frames the canvas', page.evaluate('window.__minOpacity') == 1
              and page.evaluate("document.querySelector('.react-flow__viewport').style.transform") == vp0, f"min opacity {page.evaluate('window.__minOpacity')}")
        ctx.close()
        SSE['mode'] = 'normal'

        # ---------------- WI-0035: approve and revoke need the passcode (SPEC §4.10, WAY-23) ----------------
        ctx = browser.new_context(**DESK)
        page = ctx.new_page()
        page.on('pageerror', lambda e: errors.append(f'checks-passcode: pageerror {e}'))
        page.goto(base + '#fw-drv-sht3x--runtime')
        wait_ready(page)
        settle(page, 400)
        node(page, 'crc').click()
        settle(page, 400)
        hb = page.locator('[data-testid="hint-bar"]')
        check('live: the hint bar says approve needs passcode', hb.locator('[data-hint="passcode"]').count() == 1
              and 'approve needs passcode' in hb.inner_text(), hb.inner_text() if hb.count() else 'none')
        page.keyboard.press('a')
        settle(page, 300)
        dlg = page.locator('[data-testid="dialog-passcode"]')
        check('a with no passcode set asks to create one, typed twice', dlg.count() == 1 and dlg.locator('input[type=password]').count() == 2
              and 'Create' in dlg.inner_text() and not APPROVER['posts'], dlg.inner_text() if dlg.count() else 'none')
        page.screenshot(path=os.path.join(SHOTS, 'desktop-40-passcode-create.png'))
        dlg.locator('[data-testid="passcode"]').fill('short')
        dlg.locator('[data-testid="passcode-again"]').fill('short')
        dlg.locator('[data-testid="passcode-send"]').click()
        settle(page, 150)
        check('a passcode under 8 characters is refused in the dialog', 'At least 8' in dlg.locator('[data-testid="passcode-error"]').inner_text() and APPROVER['passcode'] is None)
        dlg.locator('[data-testid="passcode"]').fill('fake-pass-1')
        dlg.locator('[data-testid="passcode-again"]').fill('fake-pass-2')
        dlg.locator('[data-testid="passcode-send"]').click()
        settle(page, 150)
        check('two passcodes that differ are refused', 'differ' in dlg.locator('[data-testid="passcode-error"]').inner_text() and APPROVER['passcode'] is None)
        dlg.locator('[data-testid="passcode-again"]').fill('fake-pass-1')
        dlg.locator('[data-testid="passcode-send"]').click()
        settle(page, 500)
        post = APPROVER['posts'][-1] if APPROVER['posts'] else {}
        check('creating the passcode then approves the block, with the token, from the hub origin, naming no one',
              dlg.count() == 0 and post.get('path') == '/api/approve' and post.get('body') == {'module': 'fw.drv.sht3x', 'scope': 'facet:runtime#crc'}
              and post.get('auth') == 'Bearer tok-1' and bool(post.get('origin')) and node(page, 'crc').locator('[data-mark="approved"]').count() == 1, str(post))
        check('with a session the hint bar no longer asks for the passcode', hb.locator('[data-hint="passcode"]').count() == 0 and hb.locator('[data-hint="unapprove"]').count() == 1)
        n0 = len(APPROVER['posts'])
        page.keyboard.press('u')
        settle(page, 400)
        post = APPROVER['posts'][-1]
        check('u revokes in the engine by key, no second passcode prompt', len(APPROVER['posts']) == n0 + 1 and post['path'] == '/api/revoke'
              and post['body'] == {'module': 'fw.drv.sht3x', 'scope': 'facet:runtime#crc'} and page.locator('[data-testid="dialog-passcode"]').count() == 0
              and node(page, 'crc').locator('[data-mark="changed"]').count() == 1, str(post))
        hb.locator('[data-hint="approve"]').click()
        settle(page, 400)
        check('the hint bar approve works by click with the session', APPROVER['posts'][-1]['path'] == '/api/approve' and node(page, 'crc').locator('[data-mark="approved"]').count() == 1)
        APPROVER['tokens'].clear()  # the session expires in the engine
        page.keyboard.press('u')
        settle(page, 400)
        check('an expired session asks for the passcode again (one field)', dlg.count() == 1 and dlg.locator('input[type=password]').count() == 1
              and node(page, 'crc').locator('[data-mark="approved"]').count() == 1)
        page.screenshot(path=os.path.join(SHOTS, 'desktop-41-passcode-login.png'))
        dlg.locator('[data-testid="passcode"]').fill('wrong-pass')
        dlg.locator('[data-testid="passcode"]').press('Enter')
        settle(page, 300)
        check('a wrong passcode says so and keeps the dialog open', dlg.count() == 1 and 'wrong passcode' in dlg.locator('[data-testid="passcode-error"]').inner_text())
        dlg.locator('[data-testid="passcode"]').fill('fake-pass-1')
        dlg.locator('[data-testid="passcode"]').press('Enter')
        settle(page, 500)
        check('the right passcode then runs the revoke', dlg.count() == 0 and APPROVER['posts'][-1]['path'] == '/api/revoke'
              and APPROVER['posts'][-1]['auth'] == 'Bearer tok-2' and node(page, 'crc').locator('[data-mark="changed"]').count() == 1)
        ctx.close()
        # phone: the same dialog fits the screen with thumb-sized fields
        ctx = browser.new_context(**PHONE)
        page = ctx.new_page()
        page.on('pageerror', lambda e: errors.append(f'checks-passcode-phone: pageerror {e}'))
        page.goto(base + '#fw-drv-sht3x--runtime')
        wait_ready(page)
        settle(page, 500)
        node(page, 'crc').click(button='right')
        settle(page, 250)
        page.locator('[data-testid="context-menu"] [data-item="approve"]').click()
        settle(page, 300)
        dlg = page.locator('[data-testid="dialog-passcode"]')
        box = dlg.bounding_box() if dlg.count() else None
        field = dlg.locator('[data-testid="passcode"]').bounding_box() if dlg.count() else None
        check('phone: a new session asks for the passcode in a dialog that fits, fields at least 44 px tall',
              box is not None and box['x'] >= 0 and box['x'] + box['width'] <= 390 and field is not None and field['height'] >= 44, f'{box} {field}')
        page.screenshot(path=os.path.join(SHOTS, 'phone-37-passcode.png'))
        ctx.close()

        # ---------------- WI-0077: the editor link and token only after the passcode, kept for the tab (SPEC §5.3) ----------------
        ctx = browser.new_context(**DESK)
        ctx.add_init_script("window.__opened = []; window.open = (u) => { window.__opened.push(String(u)); return null; };")
        page = ctx.new_page()
        page.on('pageerror', lambda e: errors.append(f'checks-editor: pageerror {e}'))
        page.goto(base + '#fw-drv-sht3x--runtime')
        wait_ready(page)
        settle(page, 600)
        ed = page.locator('[data-testid="module-artifacts"] [data-testid="open-in-editor"]')
        check('without a session "Open in editor" is a locked button: no link, no token in the page', ed.count() == 1 and ed.get_attribute('data-locked') == '1'
              and ed.get_attribute('href') is None and 'fake-editor-token' not in page.content(), f'{ed.count()}')
        logins0 = APPROVER['logins']
        ed.click()
        settle(page, 300)
        dlg = page.locator('[data-testid="dialog-passcode"]')
        check('Open in editor asks for the passcode first', dlg.count() == 1 and 'editor' in dlg.inner_text().lower() and not page.evaluate('window.__opened.length'))
        page.screenshot(path=os.path.join(SHOTS, 'desktop-43-editor-passcode.png'))
        dlg.locator('[data-testid="passcode"]').fill('fake-pass-1')
        dlg.locator('[data-testid="passcode"]').press('Enter')
        settle(page, 600)
        opened = page.evaluate('window.__opened')
        check('the right passcode opens the editor with its token and the module folder; the link stays',
              dlg.count() == 0 and len(opened) == 1 and opened[0].startswith('http://10.0.0.5:4478/?tkn=fake-editor-token') and 'folder=%2Fws' in opened[0]
              and ed.get_attribute('data-locked') is None and 'tkn=fake-editor-token' in (ed.get_attribute('href') or '') and APPROVER['logins'] == logins0 + 1, str(opened))
        APPROVER['tokens'].clear()  # the 30-minute approver session ends; the editor access is kept for the tab
        page.reload()
        wait_ready(page)
        settle(page, 600)
        check('after a reload in the same tab the editor link is there at once: asked once per tab',
              'tkn=fake-editor-token' in (ed.get_attribute('href') or '') and page.locator('[data-testid="dialog-passcode"]').count() == 0 and APPROVER['logins'] == logins0 + 1)
        ctx.close()
        ctx = browser.new_context(**DESK)
        page = ctx.new_page()
        page.on('pageerror', lambda e: errors.append(f'checks-editor-2: pageerror {e}'))
        page.goto(base + '#fw-drv-sht3x--runtime')
        wait_ready(page)
        settle(page, 600)
        ed = page.locator('[data-testid="module-artifacts"] [data-testid="open-in-editor"]')
        check('a new tab without a session is locked again', ed.count() == 1 and ed.get_attribute('data-locked') == '1')
        ctx.close()

        # ---------------- WI-0079: the user's API key on the Dev kit page, behind the passcode (SPEC §4.13) ----------------
        KEY1, KEY2 = 'sk-ant-fake-key-for-tests-0000wxyz', 'sk-ant-fake-key-for-tests-1111abcd'  # fakes, never real keys
        ctx = browser.new_context(**DESK)
        page = ctx.new_page()
        page.on('pageerror', lambda e: errors.append(f'checks-apikey: pageerror {e}'))
        page.goto(base + '#workspace--overview')
        wait_ready(page)
        settle(page, 400)
        page.locator('[data-testid="tab-devkit"]').click()
        settle(page, 400)
        ak = page.locator('[data-testid="settings-apikey"]')
        check('the Dev kit page has Settings with the API key: not set', ak.count() == 1 and ak.get_attribute('data-set') == '0' and 'not set' in ak.inner_text())
        ak.locator('[data-testid="apikey-set"]').click()
        settle(page, 150)
        inp = ak.locator('[data-testid="apikey-input"]')
        check('the key input is masked', inp.count() == 1 and inp.get_attribute('type') == 'password' and inp.get_attribute('autocomplete') == 'off')
        inp.fill('sk-ant-not a key')
        ak.locator('[data-testid="apikey-save"]').click()
        settle(page, 300)
        dlg = page.locator('[data-testid="dialog-passcode"]')
        box = dlg.bounding_box() if dlg.count() else None
        top = page.evaluate("(p) => { const e = document.elementFromPoint(p.x, p.y); return !!e && !!e.closest('[data-testid=dialog-passcode]'); }",
                            {'x': box['x'] + box['width'] / 2, 'y': box['y'] + 20} if box else {'x': 0, 'y': 0})
        check('saving without a session asks for the passcode, above the Dev kit page, and sends nothing yet',
              dlg.count() == 1 and 'API key' in dlg.inner_text() and top and not SECRETS['posts'], dlg.inner_text() if dlg.count() else 'none')
        dlg.locator('[data-testid="passcode"]').fill('fake-pass-1')
        dlg.locator('[data-testid="passcode"]').press('Enter')
        settle(page, 500)
        err = ak.locator('[data-testid="apikey-error"]')
        check('a malformed key is refused with a message that does not repeat it; the field stays for a fix',
              err.count() == 1 and 'not an Anthropic API key' in err.inner_text() and 'not a key' not in err.inner_text() and inp.count() == 1 and SECRETS['key'] is None)
        inp.fill(KEY1)
        ak.locator('[data-testid="apikey-save"]').click()
        settle(page, 500)
        post = SECRETS['posts'][-1]
        check('the key is sent once with the session from the hub origin; the page then shows only its last 4',
              post['method'] == 'POST' and post['body'] == {'key': KEY1} and post['auth'].startswith('Bearer tok-') and bool(post['origin'])
              and dlg.count() == 0 and inp.count() == 0 and '····wxyz' in ak.inner_text() and KEY1 not in page.content()
              and page.evaluate("JSON.stringify({...sessionStorage}) + JSON.stringify({...localStorage})").find('sk-ant-') == -1, ak.inner_text())
        page.screenshot(path=os.path.join(SHOTS, 'desktop-44-apikey.png'))
        n0 = len(SECRETS['posts'])
        ak.locator('[data-testid="apikey-set"]').click()
        settle(page, 150)
        inp.fill(KEY2)
        inp.press('Enter')
        settle(page, 500)
        check('Replace with the session: no second passcode prompt, last 4 updated', len(SECRETS['posts']) == n0 + 1 and dlg.count() == 0
              and SECRETS['key'] == KEY2 and '····abcd' in ak.inner_text())
        ak.locator('[data-testid="apikey-remove"]').click()
        settle(page, 500)
        check('Remove deletes the key in the engine; the page says not set', SECRETS['posts'][-1]['method'] == 'DELETE' and SECRETS['key'] is None
              and ak.get_attribute('data-set') == '0' and ak.locator('[data-testid="apikey-remove"]').count() == 0)
        ctx.close()
        ctx = browser.new_context(**PHONE)
        page = ctx.new_page()
        page.on('pageerror', lambda e: errors.append(f'checks-apikey-phone: pageerror {e}'))
        page.goto(base + '#workspace--overview')
        wait_ready(page)
        settle(page, 400)
        page.locator('[data-testid="tab-devkit"]').tap()
        settle(page, 400)
        ak = page.locator('[data-testid="settings-apikey"]')
        ak.locator('[data-testid="apikey-set"]').tap()
        settle(page, 200)
        b = ak.locator('[data-testid="apikey-input"]').bounding_box()
        check('phone: the key field fits the screen and is thumb-sized', b is not None and b['x'] >= 0 and b['x'] + b['width'] <= 390 and b['height'] >= 40, str(b))
        page.screenshot(path=os.path.join(SHOTS, 'phone-38-apikey.png'))
        ctx.close()

        # ---------------- WI-0076: run checks is a queued request for the director, not a chat message (SPEC §4.12) ----------------
        ctx = browser.new_context(**DESK)
        page = ctx.new_page()
        page.on('pageerror', lambda e: errors.append(f'checks-run: pageerror {e}'))
        page.goto(base + '#fw-drv-sht3x--runtime')
        wait_ready(page)
        settle(page, 400)
        chat0 = len(CHAT['posts'])
        search(page, 'Ask the director to run the checks')
        post = CHECKS['posts'][-1] if CHECKS['posts'] else {}
        toast = page.locator('[data-testid="toast"]')
        check('the run-checks command queues a request in the engine, from the hub origin, with where it was asked; no chat message',
              post.get('body') == {'module': 'fw.drv.sht3x', 'facet': 'runtime'} and bool(post.get('origin')) and len(CHAT['posts']) == chat0
              and toast.count() == 1 and 'Asked the director' in toast.inner_text(), f"{post} chat {len(CHAT['posts']) - chat0}")
        page.locator('[data-testid="tab-releases"]').click()
        settle(page, 500)
        st = page.locator('[data-testid="checks-status"]')
        check('Releases shows the last checks result and the request waiting for the director, run disabled while it waits',
              st.count() == 1 and st.get_attribute('data-result') == 'pass' and 'all checks passed' in st.inner_text()
              and st.locator('[data-testid="checks-waiting"]').count() == 1 and st.locator('[data-testid="checks-run"]').is_disabled(), st.inner_text() if st.count() else 'none')
        n0 = len(CHECKS['posts'])
        search(page, 'Ask the director to run the checks')
        check('asking again while one waits queues no second request', len([r for r in CHECKS['requests'] if r['status'] == 'pending']) == 1
              and len(CHECKS['posts']) == n0 + 1 and 'already waiting' in page.locator('[data-testid="toast"]').inner_text())
        # the director reports with `devkit checks done <id> --result fail`
        for r in CHECKS['requests']:
            if r['status'] == 'pending':
                r['status'] = 'done'; r['done'] = {'at': '2026-12-19T12:09:00Z', 'by': 'agent:director', 'result': 'fail', 'summary': 'engine tests: 1 failed'}
        page.reload()
        wait_ready(page)
        page.locator('[data-testid="tab-releases"]').click()
        settle(page, 500)
        check('the reported result shows on Releases: failed, with its summary, run enabled again', st.get_attribute('data-result') == 'fail'
              and 'engine tests: 1 failed' in st.inner_text() and st.locator('[data-testid="checks-waiting"]').count() == 0
              and not st.locator('[data-testid="checks-run"]').is_disabled(), st.inner_text())
        page.screenshot(path=os.path.join(SHOTS, 'desktop-42-checks.png'))
        st.locator('[data-testid="checks-run"]').click()
        settle(page, 500)
        check('Run checks on Releases queues a request and shows it waiting', CHECKS['posts'][-1]['body'] == {} and st.locator('[data-testid="checks-waiting"]').count() == 1)
        ctx.close()
        srv.shutdown()
    else:
        check('live build for the agent checks exists (npm run check builds dist-check-live)', False)

    # ---------------- WI-0049 / WI-0062: palette for everything, vim keys, `?`, hint bar (DIA-19) ----------------
    ctx = browser.new_context(**DESK)
    page = ctx.new_page()
    attach(page, 'checks-keys')
    page.goto(URL + '#fw-drv-sht3x--runtime')
    wait_ready(page)
    page.keyboard.press('?')
    settle(page, 200)
    kh = page.locator('[data-testid="key-help"]')
    cmds = page.evaluate("[...document.querySelectorAll('[data-testid=key-help] [data-key-cmd]')].map(e => e.dataset.keyCmd)")
    check('? shows every key, grouped', kh.count() == 1 and {'approve', 'unapprove', 'open', 'feedback', 'menu', 'next', 'prev', 'up', 'fit', 'note', 'request', 'go-docs', 'go-system', 'go-work', 'go-releases', 'go-devkit', 'progress', 'chat', 'keys'} <= set(cmds), str(cmds))
    page.screenshot(path=os.path.join(SHOTS, 'desktop-31-keys.png'))
    page.keyboard.press('Escape')
    settle(page, 150)
    check('Esc closes the keys overlay', kh.count() == 0)
    hb = page.locator('[data-testid="hint-bar"]')
    check('hint bar shows the view keys when nothing is selected', hb.count() == 1 and hb.locator('[data-hint="next"]').count() == 1 and hb.locator('[data-hint="keys"]').count() == 1)
    page.keyboard.press('j')
    settle(page, 500)
    first = page.locator('[data-testid="inspector-title"]').inner_text()
    page.keyboard.press('j')
    settle(page, 500)
    second = page.locator('[data-testid="inspector-title"]').inner_text()
    page.keyboard.press('k')
    settle(page, 500)
    check('j and k step through the blocks', first != second and page.locator('[data-testid="inspector-title"]').inner_text() == first, f'{first} / {second}')
    page.keyboard.press('Escape')
    node(page, 'crc').click()
    settle(page, 500)
    check('hint bar shows the selected block\'s keys: approve, request work, feedback', all(hb.locator(f'[data-hint="{k}"]').count() == 1 for k in ('approve', 'request', 'feedback', 'menu')))
    page.screenshot(path=os.path.join(SHOTS, 'desktop-32-hint-bar.png'))
    check('the hint bar fits without clipping', hb.locator('[role=toolbar]').evaluate('e => e.scrollWidth <= e.clientWidth + 1'))
    page.keyboard.press('a')
    settle(page, 300)
    check('a approves the selected block', node(page, 'crc').locator('[data-mark="approved"]').count() == 1 and hb.locator('[data-hint="unapprove"]').count() == 1)
    page.keyboard.press('u')
    settle(page, 300)
    check('u reverts the approval', node(page, 'crc').locator('[data-mark="changed"]').count() == 1 and hb.locator('[data-hint="approve"]').count() == 1)
    hb.locator('[data-hint="approve"]').click()
    settle(page, 300)
    check('the hint bar buttons do the same as the keys', node(page, 'crc').locator('[data-mark="approved"]').count() == 1)
    page.keyboard.press('r')
    settle(page, 200)
    check('r opens Request work on the selected block', page.locator('[data-testid="dialog-ask"]').count() == 1 and 'Both CRCs' in page.locator('[data-testid="dialog-ask"]').inner_text())
    page.keyboard.press('Escape')
    settle(page, 150)
    page.keyboard.press('.')
    settle(page, 200)
    check('. opens the block menu from the keyboard', page.locator('[data-testid="context-menu"]').count() == 1)
    page.keyboard.press('Escape')
    page.keyboard.press('Escape')
    settle(page, 150)
    page.keyboard.press('g')
    page.keyboard.press('d')
    settle(page, 300)
    check('g d opens Docs', page.locator('[data-testid="docs-page"]').count() == 1)
    page.keyboard.press('g')
    page.keyboard.press('w')
    settle(page, 800)
    check('g w opens Work', page.evaluate('location.hash') == '#workspace--work' and page.locator('[data-testid="docs-page"]').count() == 0)
    page.keyboard.press('/')
    settle(page, 250)
    page.locator('[data-testid="palette-input"]').fill('releases')
    settle(page, 150)
    res = page.locator('[data-testid="palette-results"]').inner_text()
    check('the palette lists pages with their keys', 'Go to Releases' in res and page.locator('[data-testid="palette-results"] [data-keys="g r"]').count() == 1, res[:120])
    page.locator('[data-testid="palette-input"]').fill('R-0.3.0')
    settle(page, 150)
    page.keyboard.press('Enter')
    settle(page, 300)
    check('the palette jumps to a release', page.locator('[data-testid="release"]').get_attribute('data-release') == 'R-0.3.0')
    page.keyboard.press('Escape')
    settle(page, 300)
    page.keyboard.press('/')
    settle(page, 250)
    page.locator('[data-testid="palette-input"]').fill('note point')
    settle(page, 150)
    page.keyboard.press('Enter')
    settle(page, 300)
    check('the palette runs actions (Note pick mode)', page.locator('[data-testid="hub-pick-done"]').count() == 1)
    page.keyboard.press('Escape')
    settle(page, 200)
    page.keyboard.press('n')
    settle(page, 200)
    check('n enters Note pick mode', page.locator('[data-testid="hub-pick-done"]').count() == 1)
    page.keyboard.press('Escape')
    settle(page, 200)
    page.keyboard.press('c')
    settle(page, 200)
    check('c says chat needs the live hub in a static build', 'live hub' in page.locator('[data-testid="toast"]').inner_text())
    ctx.close()
    ctx = browser.new_context(**PHONE)
    page = ctx.new_page()
    page.goto(URL + '#fw-drv-sht3x--runtime')
    wait_ready(page)
    check('phone: no hint bar (no keyboard)', page.locator('[data-testid="hint-bar"]').count() == 0)
    ctx.close()

    # ---------------- WI-0065: navigation history (back and forward restore the context) ----------------
    ctx = browser.new_context(**DESK)
    page = ctx.new_page()
    attach(page, 'checks-history')
    page.goto(URL + '#fw-drv-sht3x--runtime')
    wait_ready(page)
    back = page.locator('[data-testid="back"]')
    check('on-screen back is off on the first page', back.count() == 1 and back.is_disabled())
    node(page, 'crc').click()
    settle(page, 400)
    page.locator('[data-testid="tree-fw.drv.rgbled"]').click()
    settle(page, 800)
    h_other = page.evaluate('location.hash')
    page.keyboard.press('g')
    page.keyboard.press('d')
    settle(page, 300)
    back.click()
    settle(page, 600)
    check('back closes the page and returns to the module', page.locator('[data-testid="docs-page"]').count() == 0 and page.evaluate('location.hash') == h_other)
    back.click()
    settle(page, 900)
    check('back again returns to the driver with its block still selected', page.evaluate('location.hash') == '#fw-drv-sht3x--runtime'
          and 'Both CRCs' in page.locator('[data-testid="inspector-title"]').inner_text())
    page.go_forward()
    settle(page, 900)
    check('browser forward goes forward again', page.evaluate('location.hash') == h_other)
    page.go_back()
    settle(page, 900)
    check('browser back works the same as the on-screen back', page.evaluate('location.hash') == '#fw-drv-sht3x--runtime')
    page.locator('[data-testid="progress"]').click()
    settle(page, 300)
    page.locator('[data-testid="progress-question"]').first.click()
    settle(page, 900)
    jumped = page.locator('[data-testid="progress-panel"]').count() == 0 and page.evaluate('location.hash') == '#workspace--work'
    back.click()
    settle(page, 900)
    check('back from an item returns to the Progress panel it was opened from', jumped and page.locator('[data-testid="progress-panel"]').count() == 1
          and page.evaluate('location.hash') == '#fw-drv-sht3x--runtime')
    ctx.close()

    # ---------------- WI-0066: module context bar (where it belongs, what it is wired to) ----------------
    ctx = browser.new_context(**DESK)
    page = ctx.new_page()
    attach(page, 'checks-context')
    page.goto(URL + '#fw-drv-sht3x--runtime')
    wait_ready(page)
    cb = page.locator('[data-testid="context-bar"]')
    check('context bar: up, repo, layer and siblings of the driver', cb.count() == 1 and 'Drivers' in cb.locator('[data-testid="ctx-up"]').inner_text()
          and 'Firmware platform' in cb.locator('[data-testid="ctx-place"]').inner_text() and 'platform' in cb.locator('[data-testid="ctx-place"]').inner_text()
          and '1 of 2' in cb.locator('[data-testid="ctx-siblings"]').inner_text(), cb.inner_text().replace('\n', ' | ') if cb.count() else 'none')
    cb.locator('[data-testid="ctx-uses"]').click()
    uses = page.evaluate("[...document.querySelectorAll('[data-testid=ctx-uses-list] [data-module]')].map(e => e.dataset.module)")
    check('context bar: what it uses (interfaces it requires or implements)', uses == ['fw.iface.env_sensor', 'fw.hal.i2c', 'fw.hal.timer'], str(uses))
    page.screenshot(path=os.path.join(SHOTS, 'desktop-34-context-bar.png'))
    page.locator('[data-testid="ctx-uses-list"] [data-module="fw.hal.i2c"]').click()
    settle(page, 800)
    cb.locator('[data-testid="ctx-usedby"]').click()
    used = page.evaluate("[...document.querySelectorAll('[data-testid=ctx-usedby-list] [data-module]')].map(e => e.dataset.module)")
    check('context bar: who uses it', page.evaluate('location.hash').startswith('#fw-hal-i2c--') and set(used) == {'fw.drv.sht3x', 'thermo.board'}, str(used))
    page.keyboard.press('Escape')
    page.locator('[data-testid="ctx-usedby"]').click()
    page.keyboard.press('h')
    settle(page, 800)
    check('h goes up to the parent', page.evaluate('location.hash').startswith('#fw-hal--'), page.evaluate('location.hash'))
    page.keyboard.press('o')
    settle(page, 800)
    first = page.evaluate('location.hash')
    page.keyboard.press('J')
    settle(page, 800)
    second = page.evaluate('location.hash')
    page.keyboard.press('K')
    settle(page, 800)
    check('o goes down into the first module inside; J and K step through its siblings', first.startswith('#fw-hal-') and second != first and page.evaluate('location.hash') == first, f'{first} {second}')
    go(page, 'workspace--overview')
    check('the workspace root has no context bar', page.locator('[data-testid="context-bar"]').count() == 0)
    ctx.close()
    ctx = browser.new_context(**PHONE)
    page = ctx.new_page()
    page.goto(URL + '#fw-drv-sht3x--runtime')
    wait_ready(page)
    page.locator('[data-testid="context-open"]').tap()
    settle(page, 300)
    cbp = page.locator('[data-testid="context-bar"]')
    check('phone: the context opens from one button in the module header, as full-width rows', cbp.count() == 1
          and {'fw.drivers', 'fw.drv.rgbled', 'fw.hal.i2c', 'fw.hal.timer', 'fw.iface.env_sensor'} <= set(cbp.locator('[data-module]').evaluate_all('es => es.map(e => e.dataset.module)'))
          and page.evaluate('document.scrollingElement.scrollWidth') <= 390)
    page.screenshot(path=os.path.join(SHOTS, 'phone-19-context-bar.png'))
    ctx.close()

    # ---------------- WI-0051: dev kit or content on every element (DIA-18) ----------------
    ctx = browser.new_context(**DESK)
    page = ctx.new_page()
    attach(page, 'checks-origin')
    page.goto(URL + '#workspace--system')
    wait_ready(page)
    settle(page, 600)
    og = lambda loc: loc.locator('[data-origin]').first.get_attribute('data-origin') if loc.locator('[data-origin]').count() else None
    check('system: repo containers say dev kit or content', og(node(page, 'box:engine')) == 'devkit' and og(node(page, 'box:fw-platform')) == 'content'
          and og(node(page, 'box:thermo-alarm')) == 'content', f"{og(node(page, 'box:engine'))} {og(node(page, 'box:fw-platform'))}")
    go(page, 'fw-drv-sht3x--runtime')
    tree = {k: og(page.locator(f'[data-testid="tree-{k}"]')) for k in ('foundation', 'engine', 'viewer', 'fw-platform', 'thermo-alarm', 'fw.drv.sht3x')}
    check('tree: each repo is marked where its origin starts', tree == {'foundation': 'devkit', 'engine': 'devkit', 'viewer': 'devkit', 'fw-platform': 'content', 'thermo-alarm': 'content', 'fw.drv.sht3x': None}, str(tree))
    check('module header and module popup say content for a firmware driver', og(page.locator('[data-testid="module-header"]')) == 'content'
          and og(page.locator('[data-testid="inspector-module"]')) == 'content')
    go(page, 'viewer--ui')
    check('module header says dev kit for the viewer', og(page.locator('[data-testid="module-header"]')) == 'devkit')
    page.keyboard.press('g')
    page.keyboard.press('d')
    settle(page, 300)
    dgo = {k: og(page.locator(f'[data-testid="docs-list"] [data-group="{k}"] [data-testid="docs-group"]').first) for k in ('foundation:', 'fw-platform:', 'workspace:development')}
    check('docs: each repo tree says dev kit or content; workspace groups say nothing', dgo == {'foundation:': 'devkit', 'fw-platform:': 'content', 'workspace:development': None}, str(dgo))
    page.keyboard.press('g')
    page.keyboard.press('r')
    settle(page, 300)
    rel = page.locator('[data-testid="release"]')
    check('releases: the release and each item say dev kit or content', og(rel) in ('devkit', 'content', 'mixed')
          and rel.locator('[data-testid="release-item"] [data-origin]').count() >= 3, og(rel) or 'none')
    texts = page.evaluate("[...document.querySelectorAll('[data-origin]')].map(e => e.textContent.trim())")
    check('every origin badge says it in words (colour is never alone)', texts and all(t in ('dev kit', 'content', 'dev kit + content') for t in texts), str(set(texts)))
    page.screenshot(path=os.path.join(SHOTS, 'desktop-33-origin-releases.png'))
    page.keyboard.press('Escape')
    go(page, 'workspace--work')
    node(page, 'wi:WI-0006').click()
    settle(page, 500)
    check('a work item block says whose it is', page.locator('[data-testid="inspector-origin"] [data-origin]').get_attribute('data-origin') == 'devkit')
    page.keyboard.press('Escape')
    page.keyboard.press('/')
    settle(page, 200)
    page.locator('[data-testid="palette-input"]').fill('engine core')
    settle(page, 150)
    check('palette: modules say dev kit or content', page.locator('[data-testid="palette-results"] [data-origin="devkit"]').count() >= 1)
    page.keyboard.press('Escape')
    ctx.close()

    # ---------------- WI-0022: sketch and sticky notes on any view (DIA-12) ----------------
    ctx = browser.new_context(**DESK)
    page = ctx.new_page()
    attach(page, 'checks-sketch')
    page.goto(URL + '#fw-drv-sht3x--runtime')
    wait_ready(page)
    stored = lambda key: (page.evaluate("JSON.parse(localStorage.getItem('devkit.drafts.v1') || '{}')").get(key) or {}).get('marks', [])
    pt = pane_point(page)
    page.locator('[data-testid="tool-note"]').click()
    page.mouse.click(pt['x'], pt['y'])
    settle(page, 300)
    check('note tool: a click places a sticky note and opens its text', page.locator('[data-testid="dialog-note"]').count() == 1)
    page.locator('[data-testid="note-text"]').fill('**Split** the CRC check per word')
    page.locator('[data-testid="note-save"]').click()
    settle(page, 300)
    notes = page.locator('[data-testid="sketch-note"]')
    check('the note shows over the view in the draft colour', notes.count() == 1 and 'Split the CRC' in notes.inner_text()
          and page.locator('[data-testid="tool-select"]').get_attribute('aria-pressed') == 'true')
    def drag(tool, dx, dy, steps=6):
        p0 = pane_point(page)
        page.locator(f'[data-testid="tool-{tool}"]').click()
        page.mouse.move(p0['x'], p0['y']); page.mouse.down()
        page.mouse.move(p0['x'] + dx, p0['y'] + dy, steps=steps); page.mouse.up()
        settle(page, 250)
    drag('rect', -120, -60)
    drag('arrow', 90, -40)
    drag('pen', 60, 30, 12)
    types = sorted(m['type'] for m in stored('fw.drv.sht3x|runtime'))
    check('box, arrow and pen strokes are draft marks (SPEC §3.2)', types == ['arrow', 'note', 'pen', 'rect'] and page.locator('[data-mark-type="rect"]').count() == 1
          and page.locator('[data-mark-type="arrow"]').count() == 1 and page.locator('[data-mark-type="pen"]').count() == 1, str(types))
    check('sketch marks count in the draft bar', 'Draft: 4 changes' in page.locator('[data-testid="draft-bar"]').inner_text())
    page.screenshot(path=os.path.join(SHOTS, 'desktop-27-sketch.png'))
    notes.first.click(button='right')
    settle(page, 200)
    items = menu_items(page)
    check('right-click a mark: edit note, delete sketch', items == ['edit-note', 'delete-mark'], str(items))
    page.locator('[data-testid="context-menu"] [data-item="delete-mark"]').click()
    settle(page, 200)
    check('deleting a mark drops it from the draft', page.locator('[data-testid="sketch-note"]').count() == 0 and len(stored('fw.drv.sht3x|runtime')) == 3)
    mark = lambda t: next(m for m in stored('fw.drv.sht3x|runtime') if m['type'] == t)
    r0 = mark('rect')
    rb = page.locator('[data-mark-type="rect"]').first.bounding_box()
    gx, gy = rb['x'] + rb['width'] - 1, rb['y'] + rb['height'] / 2   # the right edge: the left one may sit under the tool column
    page.mouse.move(gx, gy); page.mouse.down()
    page.mouse.move(gx + 60, gy + 30, steps=6); page.mouse.up()
    settle(page, 250)
    r1 = mark('rect')
    check('select tool: dragging a mark moves it', r1['x'] > r0['x'] + 20 and r1['y'] > r0['y'] + 10 and r1['w'] == r0['w'], f"{r0['x']},{r0['y']} -> {r1['x']},{r1['y']}")
    hb = page.locator('[data-testid="mark-handle-se"]').bounding_box()
    page.mouse.move(hb['x'] + 5, hb['y'] + 5); page.mouse.down()
    page.mouse.move(hb['x'] + 85, hb['y'] + 45, steps=6); page.mouse.up()
    settle(page, 250)
    r2 = mark('rect')
    check('dragging the corner handle resizes it', r2['w'] > r1['w'] + 30 and r2['h'] > r1['h'] + 15 and r2['x'] == r1['x'], f"{r1['w']}x{r1['h']} -> {r2['w']}x{r2['h']}")
    a0 = mark('arrow')
    ab = page.locator('[data-mark-type="arrow"]').first.bounding_box()
    page.mouse.click(ab['x'] + ab['width'] / 2, ab['y'] + ab['height'] / 2)
    settle(page, 150)
    eb = page.locator('[data-testid="mark-handle-end"]').bounding_box()
    page.mouse.move(eb['x'] + 5, eb['y'] + 5); page.mouse.down()
    page.mouse.move(eb['x'] + 65, eb['y'] + 5, steps=6); page.mouse.up()
    settle(page, 250)
    a1 = mark('arrow')
    check('an arrow is reshaped by dragging its end', a1['x2'] > a0['x2'] + 20 and a1['x'] == a0['x'], f"{a0['x2']} -> {a1['x2']}")
    page.keyboard.press('Delete')
    settle(page, 200)
    check('Delete removes the picked mark', [m['type'] for m in stored('fw.drv.sht3x|runtime')].count('arrow') == 0 and len(stored('fw.drv.sht3x|runtime')) == 2)
    pt = pane_point(page)
    page.locator('[data-testid="tool-note"]').click()
    page.mouse.click(pt['x'], pt['y'])
    settle(page, 250)
    page.locator('[data-testid="note-text"]').fill('**Check** the `crc` first\n\n- per word\n- then both')
    page.locator('[data-testid="note-save"]').click()
    settle(page, 250)
    n = page.locator('[data-testid="sketch-note"]').last
    check('sticky notes take simple markdown', n.locator('strong').count() == 1 and n.locator('code').count() == 1 and n.locator('li').count() == 2)
    page.screenshot(path=os.path.join(SHOTS, 'desktop-28-sketch-edit.png'))
    page.locator('[data-testid="tool-rect"]').click()
    page.keyboard.press('Escape')
    check('Esc puts the sketch tool away', page.locator('[data-testid="sketch-surface"]').count() == 0)
    go(page, 'fw-drv-sht3x--overview')
    drag('ellipse', 100, 50)
    check('derived views take sketches too (marks only)', len(stored('fw.drv.sht3x|overview')) == 1 and page.locator('[data-testid="draft-bar"]').count() == 1)
    pt = pane_point(page)
    page.mouse.dblclick(pt['x'], pt['y'])
    settle(page, 300)
    check('derived views still refuse block edits', page.locator('[data-testid="dialog-edit"]').count() == 0)
    page.reload()
    wait_ready(page)
    check('static sketches survive a reload', page.locator('[data-mark-type="ellipse"]').count() == 1)
    # system view folds the module tree while its subject list shows
    go(page, 'workspace--system')
    settle(page, 300)
    rail_on_system = page.locator('aside[aria-label="Module tree"]').count()
    go(page, 'fw-drv-sht3x--runtime')
    settle(page, 400)
    check('System view folds the module tree; it comes back after', rail_on_system == 0 and page.locator('aside[aria-label="Module tree"]').count() == 1)
    ctx.close()

    # ---------------- reload with hash restores view ----------------
    ctx = browser.new_context(**DESK)
    page = ctx.new_page()
    attach(page, 'checks-reload')
    page.goto(URL + '#fw-sched--runtime')
    wait_ready(page)
    check('loading with hash restores the view', 'Cooperative scheduler' in page.locator('[data-testid="module-header"] h1').inner_text()
          and page.locator('[data-testid="facet-runtime"]').get_attribute('aria-selected') == 'true')
    ctx.close()

    # ---------------- hot snapshot / ready path ----------------
    ctx = browser.new_context(**DESK)
    ctx.add_init_script('''window.__snap = null; window.claude = { hot: {
        snapshot: fn => { window.__snap = fn; },
        ready: start => setTimeout(() => start({ module: 'fw.drv.sht3x', facet: 'tests', selected: 'tc:SHT3X-TC-003', approvals: {} }), 30) } };''')
    page = ctx.new_page()
    attach(page, 'checks-hot')
    page.goto(URL)
    wait_ready(page)
    snap = page.evaluate('window.__snap && window.__snap()')
    check('hot.ready restores module/facet/selection', page.evaluate('location.hash') == '#fw-drv-sht3x--tests'
          and page.locator('[data-testid="inspector-title"]').count() == 1, page.evaluate('location.hash'))
    check('hot.snapshot returns plain JSON state', isinstance(snap, dict) and snap.get('module') == 'fw.drv.sht3x' and snap.get('selected') == 'tc:SHT3X-TC-003', json.dumps(snap)[:120])
    ctx.close()

    # ---------------- phone behaviour ----------------
    ctx = browser.new_context(**PHONE)
    page = ctx.new_page()
    attach(page, 'checks-phone')
    page.goto(URL + '#thermo-alarm--runtime')
    wait_ready(page)
    h0 = page.evaluate('location.hash')
    node(page, 'sample').tap()
    settle(page, 700)
    sheet = page.locator('[data-testid="sheet"]')
    check('phone: tap opens bottom sheet without navigating', sheet.count() == 1 and page.evaluate('location.hash') == h0)
    check('phone: sheet is lean (Details closed)', sheet.locator('[data-testid="details-body"]').count() == 0 and sheet.locator('[data-testid="details-toggle"]').count() == 1)
    nb = node(page, 'sample').bounding_box()
    sb = sheet.bounding_box()
    check('phone: selected node stays visible above the sheet', nb and sb and nb['y'] + nb['height'] <= sb['y'] + 1 and nb['y'] >= 100, f'node bottom {nb and round(nb["y"] + nb["height"])} sheet top {sb and round(sb["y"])}')
    small = page.evaluate('''() => { const out=[]; document.querySelectorAll('header button, [role=tablist] button, [data-testid=module-header] button, [data-testid=sheet] [aria-label=Close], [data-testid=approve], [data-testid=open], [data-testid=sheet-handle], [data-testid=details-toggle]').forEach(b => {
        const r = b.getBoundingClientRect(); if (r.width && r.height && (r.height < 40 || r.width < 40)) out.push((b.getAttribute('aria-label')||b.innerText).slice(0,24)+':'+Math.round(r.width)+'x'+Math.round(r.height)); }); return out; }''')
    check('phone: primary tap targets >= 40x40 px', not small, '; '.join(small[:8]))
    page.locator('[data-testid="sheet"] [aria-label="Close"]').tap()
    settle(page, 1200)
    check('phone: sheet closes', page.locator('[data-testid="sheet"]').count() == 0)
    over = page.evaluate('''() => { const out=[]; document.querySelectorAll('.fx-node .fx-label').forEach(el => {
        const n = el.closest('.fx-node'); const r = el.getBoundingClientRect(); const b = n.getBoundingClientRect();
        if (r.right > b.right + 1.5 || r.bottom > b.bottom + 1.5) out.push(n.dataset.nodeId); }); return out; }''')
    check('phone: no label overflows its node (runtime)', not over, ','.join(over[:5]))
    ctx.close()

    engine_export_checks(browser)

    check('no console errors', not errors, ' | '.join(errors[:5]))
    check('no network requests (fully self-contained)', not external, ' | '.join(external[:3]))


if __name__ == '__main__':
    only_shots = '--shots' in sys.argv
    only_checks = '--checks' in sys.argv
    with sync_playwright() as pw:
        chrome = '/usr/bin/google-chrome'
        browser = pw.chromium.launch(executable_path=chrome if os.path.exists(chrome) else None, args=['--no-sandbox'], headless=True)
        if not only_checks:
            shots(browser)
        if not only_shots:
            checks(browser)
        browser.close()
    if not only_checks and only_shots:
        print('console errors:', errors or 'none')
    failed = [r for r in results if not r[1]]
    print(f'\n{len(results) - len(failed)}/{len(results)} checks passed')
    sys.exit(1 if failed else 0)
