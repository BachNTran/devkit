#!/usr/bin/env python3
"""Dev Kit architecture diagrams.

Each diagram is defined ONCE as data (nodes + edges) and emitted as both
  <name>.drawio  (uncompressed draw.io, editable, real connected edges)
  <name>.svg     (hand-rendered, same geometry and colours)

Regenerate:  python3 gen.py
"""
import html
import os
from xml.etree import ElementTree as ET
from xml.sax.saxutils import escape as xesc

HERE = os.path.dirname(os.path.abspath(__file__))

# ---------------------------------------------------------------- palette
BG = '#0B0F0D'
CFILL, CSTROKE, CTITLE = '#111613', '#232C27', '#8DA295'
NFILL, NSTROKE, TEXT, SUB = '#161C19', '#2B3530', '#F0F5F1', '#8DA295'
# owner palette (WI-0019): mint and lime accents, warm amber, no blue or purple
ACC = dict(mint='#5EEAD4', lime='#A3E635', amber='#F2B450',
           sage='#9CC5A8', sand='#D8C79A', stone='#6E8276')
EDGE = dict(read='#5EEAD4', write='#D8C79A', other='#6E7C73')
ELABEL = dict(read='#9FF3E6', write='#E8DDBA', other='#AEBDB3')
FONT = ("Inter, -apple-system, 'Segoe UI', system-ui, Roboto, "
        "'Helvetica Neue', Arial, sans-serif")
MONO = "ui-monospace, 'SF Mono', Menlo, Consolas, 'DejaVu Sans Mono', monospace"


def mix(a, b, t):
    pa = [int(a[i:i + 2], 16) for i in (1, 3, 5)]
    pb = [int(b[i:i + 2], 16) for i in (1, 3, 5)]
    return '#%02X%02X%02X' % tuple(round(x * t + y * (1 - t)) for x, y in zip(pa, pb))


# ------------------------------------------------------------ text metrics
try:
    from PIL import ImageFont
    _P = {
        ('r', 0): '/usr/share/fonts/opentype/inter/Inter-Regular.otf',
        ('b', 0): '/usr/share/fonts/opentype/inter/Inter-Bold.otf',
        ('r', 1): '/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf',
        ('b', 1): '/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf',
    }
    _F = {}
    for k, p in _P.items():
        if os.path.exists(p):
            _F[k] = ImageFont.truetype(p, 100)
except Exception:  # pragma: no cover
    _F = {}


def tw(s, size, bold=False, mono=False):
    f = _F.get(('b' if bold else 'r', 1 if mono else 0))
    if f:
        return f.getlength(s) * size / 100.0 * 1.04
    return len(s) * size * (0.62 if mono else 0.58)


def wrap(text, maxw, size, bold=False, mono=False):
    out = []
    for para in text.split('\n'):
        words, cur = para.split(' '), ''
        for w in words:
            t = (cur + ' ' + w) if cur else w
            if cur and tw(t, size, bold, mono) > maxw:
                out.append(cur)
                cur = w
            else:
                cur = t
        out.append(cur)
    return out


# ---------------------------------------------------------------- data model
class Node:
    def __init__(self, id, label='', sub='', x=0, y=0, w=0, h=0, cls='neutral',
                 parent=None, kind='box', **o):
        self.id, self.label, self.sub = id, label, sub
        self.x, self.y, self.w, self.h = x, y, w, h
        self.cls, self.parent, self.kind = cls, parent, kind
        self.o = o


class Diagram:
    def __init__(self, name, title, W, H):
        self.name, self.title, self.W, self.H = name, title, W, H
        self.nodes, self.edges = [], []

    def n(self, *a, **k):
        node = Node(*a, **k)
        self.nodes.append(node)
        return node

    def e(self, src, dst, label='', cls='other', s=('r', None), t=('l', None),
          via=(), lt=0.5, both=False, color=None, dashed=None, arrow=True, mid=None):
        self.edges.append(dict(src=src, dst=dst, label=label, cls=cls, s=s, t=t,
                               via=list(via), lt=lt, both=both, color=color,
                               dashed=dashed, arrow=arrow, mid=mid))

    def get(self, id):
        return next(n for n in self.nodes if n.id == id)


def colors(n):
    if n.cls in ('neutral', 'note'):
        return NFILL, NSTROKE
    a = ACC[n.cls]
    return mix(a, NFILL, 0.13), a


NORMAL = {'l': (-1, 0), 'r': (1, 0), 't': (0, -1), 'b': (0, 1)}


def anchor(n, side, coord):
    if side in 'lr':
        y = n.y + n.h / 2 if coord is None else coord
        x = n.x if side == 'l' else n.x + n.w
        return (x, y), (0.0 if side == 'l' else 1.0, (y - n.y) / n.h)
    x = n.x + n.w / 2 if coord is None else coord
    y = n.y if side == 't' else n.y + n.h
    return (x, y), ((x - n.x) / n.w, 0.0 if side == 't' else 1.0)


def edge_geom(d, ed, idx):
    a, b = d.get(ed['src']), d.get(ed['dst'])
    S, sf = anchor(a, ed['s'][0], ed['s'][1])
    E, ef = anchor(b, ed['t'][0], ed['t'][1])
    sd, edn = NORMAL[ed['s'][0]], NORMAL[ed['t'][0]]
    via = ed['via']
    pts = [S] + via + [E]
    if not via:
        if abs(S[0] - E[0]) < .5 or abs(S[1] - E[1]) < .5:
            pass
        else:
            sh, eh = sd[1] == 0, edn[1] == 0
            if sh and eh:
                mx = ed['mid'] if ed['mid'] is not None else (S[0] + E[0]) / 2
                pts = [S, (mx, S[1]), (mx, E[1]), E]
            elif not sh and not eh:
                my = ed['mid'] if ed['mid'] is not None else (S[1] + E[1]) / 2
                pts = [S, (S[0], my), (E[0], my), E]
            elif sh:
                pts = [S, (E[0], S[1]), E]
            else:
                pts = [S, (S[0], E[1]), E]
    for p, q in zip(pts, pts[1:]):
        assert abs(p[0] - q[0]) < .5 or abs(p[1] - q[1]) < .5, \
            'edge %d %s->%s not orthogonal %s %s' % (idx, ed['src'], ed['dst'], p, q)
    # drop collinear interior points
    clean = [pts[0]]
    for i in range(1, len(pts) - 1):
        p, c, q = clean[-1], pts[i], pts[i + 1]
        if (abs(p[0] - c[0]) < .5 and abs(c[0] - q[0]) < .5) or \
           (abs(p[1] - c[1]) < .5 and abs(c[1] - q[1]) < .5):
            continue
        clean.append(c)
    clean.append(pts[-1])
    return clean, sf, ef


def point_at(pts, t):
    segs = [(abs(q[0] - p[0]) + abs(q[1] - p[1])) for p, q in zip(pts, pts[1:])]
    target = sum(segs) * t
    for k, ((p, q), L) in enumerate(zip(zip(pts, pts[1:]), segs)):
        if target <= L or k == len(segs) - 1:
            f = 0 if L == 0 else min(1, target / L)
            return (p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f)
        target -= L
    return pts[-1]


# ------------------------------------------------------------- text blocks
def text_lines(n):
    """List of (text, size, bold, color, mono, lineheight)."""
    o = n.o
    pad = o.get('pad', 14)
    maxw = (n.w * 0.5) if n.kind == 'diamond' else n.w - 2 * pad
    ls, ss = o.get('lsize', 13), o.get('ssize', 10.5)
    lm, sm = o.get('mono_label', False), o.get('mono_sub', False)
    out = []
    for t in (wrap(n.label, maxw, ls, True, lm) if n.label else []):
        out.append((t, ls, True, o.get('lcolor', TEXT), lm, ls * 1.32))
    for i, t in enumerate(wrap(n.sub, maxw, ss, False, sm) if n.sub else []):
        out.append((t, ss, False, o.get('scolor', SUB), sm, ss * 1.42))
    return out


def block_height(lines):
    return sum(l[5] for l in lines) + (3 if lines and any(l[2] for l in lines)
                                       and any(not l[2] for l in lines) else 0)


# -------------------------------------------------------------------- SVG
def render_svg(d):
    out = []
    A = out.append
    A('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 %d %d" width="%d" height="%d" '
      'font-family="%s">' % (d.W, d.H, d.W, d.H, xesc(FONT, {'"': '&quot;'})))
    A('<title>%s</title>' % xesc(d.title))
    A('<defs>')
    mk = {}
    for k, c in list(EDGE.items()) + [('sage', ACC['sage']), ('amber', ACC['amber'])]:
        mk[k] = c
    for k, c in mk.items():
        A('<marker id="ah-%s" viewBox="0 0 10 10" refX="9.2" refY="5" markerWidth="9" '
          'markerHeight="9" markerUnits="userSpaceOnUse" orient="auto-start-reverse">'
          '<path d="M0,1 L10,5 L0,9 z" fill="%s"/></marker>' % (k, c))
    A('</defs>')
    A('<rect x="0" y="0" width="%d" height="%d" fill="%s"/>' % (d.W, d.H, BG))

    def rect(n, fill, stroke, r, sw=1.5, dash=None):
        return ('<rect x="%g" y="%g" width="%g" height="%g" rx="%g" fill="%s" stroke="%s" '
                'stroke-width="%g"%s/>' % (n.x, n.y, n.w, n.h, r, fill, stroke, sw,
                                           ' stroke-dasharray="%s"' % dash if dash else ''))

    # containers first (creation order keeps parents before children)
    for n in d.nodes:
        if n.kind != 'container':
            continue
        st = n.o.get('stroke', CSTROKE)
        dash = n.o.get('dash')
        A(rect(n, n.o.get('fill', CFILL), st, 12, n.o.get('sw', 1.5), dash))
        ts = n.o.get('tsize', 13)
        A('<text x="%g" y="%g" font-size="%g" font-weight="700" fill="%s" letter-spacing="0.2">%s</text>'
          % (n.x + 14, n.y + n.o.get('start', 30) / 2 + ts * 0.36, ts,
             n.o.get('tcolor', CTITLE), xesc(n.label)))
    # boxes
    for n in d.nodes:
        if n.kind in ('container',):
            continue
        if n.kind == 'text':
            lines = n.label.split('\n')
            size = n.o.get('size', 14)
            col = n.o.get('color', TEXT)
            lh = size * 1.3
            top = n.y + (n.h - lh * len(lines)) / 2 if n.o.get('valign') == 'm' else n.y
            for i, ln in enumerate(lines):
                A('<text x="%g" y="%g" font-size="%g" font-weight="%s" fill="%s">%s</text>'
                  % (n.x, top + lh * i + size * 0.85, size, 700 if n.o.get('bold') else 400,
                     col, xesc(ln)))
            continue
        if n.kind == 'hline':
            A('<line x1="%g" y1="%g" x2="%g" y2="%g" stroke="%s" stroke-width="2.4"%s/>'
              % (n.x, n.y + n.h / 2, n.x + n.w, n.y + n.h / 2, n.o['color'],
                 ' stroke-dasharray="6 4"' if n.o.get('dash') else ''))
            continue
        fill, stroke = colors(n)
        dash = '5 3' if n.o.get('gen') or n.cls == 'note' else None
        if n.kind == 'diamond':
            A('<polygon points="%g,%g %g,%g %g,%g %g,%g" fill="%s" stroke="%s" stroke-width="1.6"/>'
              % (n.x + n.w / 2, n.y, n.x + n.w, n.y + n.h / 2, n.x + n.w / 2, n.y + n.h,
                 n.x, n.y + n.h / 2, fill, stroke))
        else:
            A(rect(n, fill, stroke, n.o.get('r', 10), 1.5, dash))
        lines = text_lines(n)
        H = block_height(lines)
        left = n.o.get('align') == 'left'
        pad = n.o.get('pad', 14)
        y = n.y + (n.h - H) / 2
        gapdone = False
        for (t, sz, b, col, mono, lh) in lines:
            if not b and not gapdone and any(l[2] for l in lines):
                y += 3
                gapdone = True
            x = n.x + pad if left else n.x + n.w / 2
            A('<text x="%g" y="%g" font-size="%g" font-weight="%s" fill="%s" text-anchor="%s"%s>%s</text>'
              % (x, y + lh * 0.74, sz, 700 if b else 400, col, 'start' if left else 'middle',
                 ' font-family="%s"' % xesc(MONO, {'"': '&quot;'}) if mono else '', xesc(t)))
            y += lh
    # edges
    pills = []
    for i, ed in enumerate(d.edges):
        pts, _, _ = edge_geom(d, ed, i)
        col = ed['color'] or EDGE[ed['cls']]
        mkn = ed['cls'] if not ed['color'] else {ACC['sage']: 'sage', ACC['amber']: 'amber'}.get(ed['color'], 'other')
        dash = ed['dashed'] if ed['dashed'] is not None else ed['cls'] == 'write'
        r = 9
        p = 'M%g,%g' % pts[0]
        for k in range(1, len(pts) - 1):
            a, c, b = pts[k - 1], pts[k], pts[k + 1]
            l1 = abs(c[0] - a[0]) + abs(c[1] - a[1])
            l2 = abs(b[0] - c[0]) + abs(b[1] - c[1])
            rr = min(r, l1 / 2, l2 / 2)
            def toward(p0, p1, dist):
                L = abs(p1[0] - p0[0]) + abs(p1[1] - p0[1])
                return (p0[0] + (p1[0] - p0[0]) * dist / L, p0[1] + (p1[1] - p0[1]) * dist / L)
            s1 = toward(c, a, rr)
            s2 = toward(c, b, rr)
            p += ' L%g,%g Q%g,%g %g,%g' % (s1[0], s1[1], c[0], c[1], s2[0], s2[1])
        p += ' L%g,%g' % pts[-1]
        A('<path d="%s" fill="none" stroke="%s" stroke-width="1.6" stroke-linejoin="round"%s%s%s/>'
          % (p, col, ' stroke-dasharray="6 4"' if dash else '',
             ' marker-end="url(#ah-%s)"' % mkn if ed['arrow'] else '',
             ' marker-start="url(#ah-%s)"' % mkn if ed['both'] else ''))
        if ed['label']:
            cx, cy = point_at(pts, ed['lt'])
            pills.append((cx, cy, ed['label'].split('\n'), ELABEL[ed['cls']] if not ed['color'] else col))
    for cx, cy, lines, col in pills:
        sz = 10.5
        w = max(tw(l, sz) for l in lines) + 14
        h = len(lines) * 13.5 + 6
        A('<rect x="%g" y="%g" width="%g" height="%g" rx="8" fill="%s" stroke="%s" stroke-width="1"/>'
          % (cx - w / 2, cy - h / 2, w, h, BG, CSTROKE))
        for k, l in enumerate(lines):
            A('<text x="%g" y="%g" font-size="%g" fill="%s" text-anchor="middle">%s</text>'
              % (cx, cy - h / 2 + 3 + 13.5 * k + 10.2, sz, col, xesc(l)))
    A('</svg>')
    return '\n'.join(out)


# ----------------------------------------------------------------- draw.io
def label_html(n):
    lines = text_lines(n)
    parts, prev_b = [], None
    for (t, sz, b, col, mono, lh) in lines:
        s = html.escape(t, quote=False)
        if mono:
            s = '<font face="Courier New">%s</font>' % s
        if b:
            s = '<b>%s</b>' % s
        else:
            s = '<font style="font-size:%gpx" color="%s">%s</font>' % (sz, col, s)
        parts.append(s)
    return '<br>'.join(parts)


def render_drawio(d):
    mxfile = ET.Element('mxfile', host='app.diagrams.net', version='24.0.0', type='device')
    dg = ET.SubElement(mxfile, 'diagram', name=d.title, id=d.name)
    model = ET.SubElement(dg, 'mxGraphModel', dx=str(d.W), dy=str(d.H), grid='0', gridSize='10',
                          guides='1', tooltips='1', connect='1', arrows='1', fold='1', page='1',
                          pageScale='1', pageWidth=str(d.W), pageHeight=str(d.H), background=BG,
                          math='0', shadow='0')
    root = ET.SubElement(model, 'root')
    ET.SubElement(root, 'mxCell', id='0')
    ET.SubElement(root, 'mxCell', id='1', parent='0')

    def absxy(n):
        return n.x, n.y

    for n in d.nodes:
        par = '1'
        ox = oy = 0
        if n.parent:
            p = d.get(n.parent)
            par, ox, oy = p.id, p.x, p.y
        fill, stroke = colors(n)
        if n.kind == 'container':
            st = n.o.get('stroke', CSTROKE)
            style = ('swimlane;horizontal=1;startSize=%d;rounded=1;absoluteArcSize=1;arcSize=12;'
                     'whiteSpace=wrap;html=1;collapsible=0;swimlaneLine=0;fillColor=%s;'
                     'swimlaneFillColor=%s;strokeColor=%s;strokeWidth=%g;fontColor=%s;fontSize=%g;'
                     'fontStyle=1;align=left;spacingLeft=14;verticalAlign=middle;'
                     % (n.o.get('start', 30), n.o.get('fill', CFILL), n.o.get('fill', CFILL), st,
                        n.o.get('sw', 1.5), n.o.get('tcolor', CTITLE), n.o.get('tsize', 13)))
            if n.o.get('dash'):
                style += 'dashed=1;dashPattern=%s;' % n.o['dash']
            value = html.escape(n.label, quote=False)
        elif n.kind == 'text':
            size = n.o.get('size', 14)
            style = ('text;html=1;strokeColor=none;fillColor=none;align=left;verticalAlign=%s;'
                     'whiteSpace=wrap;spacing=0;spacingLeft=0;spacingTop=0;fontSize=%g;fontColor=%s;%s'
                     % ('middle' if n.o.get('valign') == 'm' else 'top', size,
                        n.o.get('color', TEXT), 'fontStyle=1;' if n.o.get('bold') else ''))
            value = '<br>'.join(html.escape(x, quote=False) for x in n.label.split('\n'))
        elif n.kind == 'hline':
            style = 'shape=line;html=1;strokeColor=%s;strokeWidth=2.4;%s' % (
                n.o['color'], 'dashed=1;dashPattern=6 4;' if n.o.get('dash') else '')
            value = ''
        else:
            shape = 'rhombus;' if n.kind == 'diamond' else 'rounded=1;absoluteArcSize=1;arcSize=%g;' % n.o.get('r', 10)
            left = n.o.get('align') == 'left'
            style = ('%swhiteSpace=wrap;html=1;fillColor=%s;strokeColor=%s;strokeWidth=%g;fontColor=%s;'
                     'fontSize=%g;align=%s;verticalAlign=middle;spacing=4;%s%s'
                     % (shape, fill, stroke, 1.6 if n.kind == 'diamond' else 1.5, TEXT,
                        n.o.get('lsize', 13), 'left' if left else 'center',
                        'spacingLeft=%d;' % (n.o.get('pad', 14) - 2) if left else '',
                        'dashed=1;dashPattern=5 3;' if (n.o.get('gen') or n.cls == 'note') else ''))
            value = label_html(n)
        c = ET.SubElement(root, 'mxCell', id=n.id, value=value, style=style, vertex='1', parent=par)
        ET.SubElement(c, 'mxGeometry', {'x': '%g' % (n.x - ox), 'y': '%g' % (n.y - oy),
                                        'width': '%g' % n.w, 'height': '%g' % n.h, 'as': 'geometry'})
    for i, ed in enumerate(d.edges):
        pts, sf, ef = edge_geom(d, ed, i)
        col = ed['color'] or EDGE[ed['cls']]
        dash = ed['dashed'] if ed['dashed'] is not None else ed['cls'] == 'write'
        lc = ELABEL[ed['cls']] if not ed['color'] else col
        style = ('edgeStyle=orthogonalEdgeStyle;rounded=1;orthogonalLoop=1;jettySize=auto;html=1;'
                 'curved=0;strokeColor=%s;strokeWidth=1.6;endArrow=%s;endFill=1;startArrow=%s;startFill=1;'
                 'exitX=%g;exitY=%g;exitDx=0;exitDy=0;entryX=%g;entryY=%g;entryDx=0;entryDy=0;'
                 'labelBackgroundColor=%s;fontColor=%s;fontSize=10.5;%s'
                 % (col, 'block' if ed['arrow'] else 'none', 'block' if ed['both'] else 'none',
                    sf[0], sf[1], ef[0], ef[1], BG, lc,
                    'dashed=1;dashPattern=6 4;' if dash else ''))
        val = '<br>'.join(html.escape(x, quote=False) for x in ed['label'].split('\n'))
        c = ET.SubElement(root, 'mxCell', id='edge%02d' % (i + 1), value=val, style=style,
                          edge='1', parent='1', source=ed['src'], target=ed['dst'])
        g = ET.SubElement(c, 'mxGeometry', {'x': '%g' % (2 * ed['lt'] - 1), 'relative': '1', 'as': 'geometry'})
        if len(pts) > 2:
            arr = ET.SubElement(g, 'Array', {'as': 'points'})
            for p in pts[1:-1]:
                ET.SubElement(arr, 'mxPoint', x='%g' % p[0], y='%g' % p[1])
        ET.SubElement(g, 'mxPoint', {'as': 'offset'})
    ET.indent(mxfile)
    return ET.tostring(mxfile, encoding='unicode', xml_declaration=False)


def emit(d, out=HERE):
    with open(os.path.join(out, d.name + '.drawio'), 'w', encoding='utf-8') as f:
        f.write(render_drawio(d) + '\n')
    with open(os.path.join(out, d.name + '.svg'), 'w', encoding='utf-8') as f:
        f.write(render_svg(d) + '\n')


# =============================================================== DIAGRAM 1
def diagram_architecture():
    d = Diagram('devkit-architecture', 'Dev Kit — how every piece strings together', 1700, 1175)
    n, e = d.n, d.e
    n('title', 'Dev Kit — how every piece strings together', x=30, y=18, w=800, h=36, kind='text',
      size=26, bold=True)
    n('subtitle', 'v1 reference architecture', x=32, y=58, w=400, h=22, kind='text', size=14,
      color=SUB)

    # legend
    n('legend', 'Legend', x=1260, y=105, w=420, h=165, kind='container')
    n('lg_r', x=1282, y=147, w=46, h=6, kind='hline', color=EDGE['read'], parent='legend')
    n('lg_rt', 'read path (solid)', x=1340, y=142, w=200, h=16, kind='text', size=11.5,
      valign='m', parent='legend')
    n('lg_w', x=1282, y=173, w=46, h=6, kind='hline', color=EDGE['write'], dash=True, parent='legend')
    n('lg_wt', 'write path (dashed)', x=1340, y=168, w=200, h=16, kind='text', size=11.5,
      valign='m', parent='legend')
    chips = [('Foundation', 'mint'), ('Platform', 'lime'), ('Product', 'amber'),
             ('Human', 'sage'), ('Agent / LLM', 'sand'), ('Files / store', 'stone')]
    for i, (lab, c) in enumerate(chips):
        n('chip%d' % i, lab, x=1277 + (i % 3) * 132, y=198 + (i // 3) * 36, w=122, h=28, cls=c,
          parent='legend', lsize=11.5, r=8, pad=6)

    # people & agents
    n('people', 'People & agents', x=20, y=125, w=310, h=640, kind='container')
    n('human', 'Human', 'developer / architect', x=40, y=165, w=270, h=90, cls='sage', parent='people')
    n('master', 'Master orchestrator',
      'One LLM session. Keeps cross-project context, routes questions, never approves.',
      x=40, y=370, w=270, h=130, cls='sand', parent='people')
    n('workers', 'Worker agents', 'One per work item.\nEdit code + facets; run verify.',
      x=40, y=600, w=270, h=120, cls='sand', parent='people')

    # web viewer
    n('web', 'Web viewer', 'React canvas: drill-down, facet tabs, inspector, approve',
      x=895, y=150, w=320, h=110, cls='lime')

    # engine
    n('engine', 'Engine (TypeScript)', x=470, y=310, w=1210, h=545, kind='container')
    n('fd', 'Front doors', x=515, y=345, w=1080, h=135, kind='container', parent='engine',
      start=28, tsize=12, fill='#0F1411')
    n('mcp', 'MCP server',
      'devkit_get_module, devkit_get_facet, devkit_upsert_facet, devkit_verify, devkit_work_post, …',
      x=535, y=378, w=320, h=90, parent='fd')
    n('api', 'Viewer API', 'HTTP /api/model, /api/events, approve, thread reply',
      x=895, y=378, w=320, h=90, parent='fd')
    n('cli', 'CLI', 'devkit validate | lock | status | verify | approve | export | serve | mcp',
      x=1255, y=378, w=320, h=90, parent='fd')

    n('core', 'Core (read-only pipeline)', x=515, y=520, w=1080, h=160, kind='container',
      parent='engine', start=28, tsize=12, fill='#0F1411', stroke=mix(ACC['lime'], CFILL, .55))
    chain = [('loader', 'Loader', 'discover repos + module.yaml'),
             ('schema', 'Schema check', 'validate every manifest and facet'),
             ('hash', 'Hash', 'file → module → closure'),
             ('traveler', 'Traveler status', 'verified / stale / failed'),
             ('derive', 'Derive facets', 'anatomy, interfaces, requirements, tests, work'),
             ('model', 'Model', 'model.json')]
    for i, (id_, lab, sub) in enumerate(chain):
        n(id_, lab, sub, x=540 + i * 176, y=558, w=150, h=106, parent='core',
          cls='stone' if id_ == 'model' else 'neutral', pad=10)
        if i:
            e(chain[i - 1][0], id_)

    n('wl', 'Write layer (only code that writes)', x=515, y=715, w=1080, h=120, kind='container',
      parent='engine', start=28, tsize=12, fill='#0F1411', stroke=mix(ACC['sand'], CFILL, .55),
      dash='5 4')
    wr = [('w_lock', 'lock', 'module.lock.json'),
          ('w_verify', 'verify → traveler record', 'traveler.json'),
          ('w_approve', 'approve (human only)', 'block approvals'),
          ('w_upsert', 'upsert facet', 'facets/*.facet.yaml'),
          ('w_post', 'post to work thread', 'work/**/thread')]
    for i, (id_, lab, sub) in enumerate(wr):
        n(id_, lab, sub, x=540 + i * 210, y=755, w=190, h=64, parent='wl', pad=8)

    # workspace
    n('ws', 'Workspace = plain files in git (source of truth; works without the engine)',
      x=30, y=915, w=1640, h=235, kind='container')
    n('r_found', 'Dev kit repo', 'foundation: standards, schemas\nplatform: engine (TypeScript),\nviewer (React), dev tools',
      x=55, y=960, w=320, h=170, cls='mint', parent='ws', lsize=15, ssize=12)
    n('r_plat', 'Core repo',
      'core (shared firmware framework):\nHAL interfaces, drivers, scheduler, host port',
      x=395, y=960, w=400, h=170, cls='lime', parent='ws', lsize=15, ssize=12)
    n('r_prod', 'Project repo', 'projects/thermo-alarm:\nmission logic, composition root, sim',
      x=815, y=960, w=300, h=170, cls='amber', parent='ws', lsize=15, ssize=12)
    n('r_work', 'work/', 'work items with threads\nreleases with locked scope',
      x=1135, y=960, w=260, h=170, cls='stone', parent='ws', lsize=15, ssize=12)
    n('r_mod', 'Every module directory',
      'module.yaml\nfacets/*.facet.yaml\nrequirements.yaml\ntestplan.yaml\nsrc/ include/ test/ fakes/ docs/\n'
      'module.lock.json (generated)\ntraveler.json (generated)',
      x=1415, y=960, w=245, h=170, cls='note', parent='ws', align='left', mono_sub=True, ssize=10.5,
      pad=12, lsize=12.5)

    # edges ------------------------------------------------------------
    e('human', 'web', 'browse · approve blocks ·\nanswer threads', s=('r', 210), t=('l', 210), lt=.5)
    e('human', 'master', 'chat: goals, decisions', s=('b', 175), t=('t', 175), both=True)
    e('master', 'mcp', 'read model\npost to threads', s=('r', 400), t=('l', 400), lt=.4)
    e('master', 'workers', 'assign work item', s=('b', 115), t=('t', 115))
    e('workers', 'master', 'questions,\nresults', s=('t', 255), t=('b', 255))
    e('workers', 'mcp', 'get facet · upsert\nfacet · verify', s=('r', 650), t=('l', 450),
      via=[(405, 650), (405, 450)], lt=.46)
    e('workers', 'ws', 'edit code, tests, facets\n(ordinary file edits)', s=('b', 175), t=('t', 175), lt=.615)
    e('web', 'api', 'HTTP', s=('b', 1055), t=('t', 1055), lt=.21)
    for door, x in (('mcp', 695), ('api', 1055), ('cli', 1415)):
        e(door, 'core', 'read', cls='read', s=('b', x), t=('t', x), lt=.615)
    e('model', 'fd', 'model', cls='read', s=('t', 1495), t=('b', 1495), lt=.75)
    e('fd', 'wl', 'write path', cls='write', s=('r', 410), t=('r', 775),
      via=[(1640, 410), (1640, 775)], lt=.5)
    e('ws', 'loader', 'reads', cls='read', s=('t', 490), t=('l', 612), via=[(490, 612)], lt=.085)
    e('wl', 'ws', 'writes: lock, traveler,\nfacets, threads', cls='write', s=('b', 1055),
      t=('t', 1055), lt=.625)
    return d


# =============================================================== DIAGRAM 2
def diagram_trust():
    d = Diagram('module-trust-loop', 'A module, its hash, and the no-retest rule', 1600, 1100)
    n, e = d.n, d.e
    n('title', 'A module, its hash, and the no-retest rule', x=30, y=18, w=900, h=36, kind='text',
      size=26, bold=True)
    n('subtitle', 'worked example: the SHT3x temperature / humidity driver', x=32, y=58, w=600, h=22,
      kind='text', size=14, color=SUB)

    n('prod', 'Product', 'thermo.app.main (composition root)', x=262, y=95, w=250, h=60, cls='amber')
    n('i2c', 'fw.hal.i2c', 'interface', x=280, y=205, w=100, h=54, cls='lime', pad=6, lsize=12)
    n('clock', 'fw.hal.clock', 'interface', x=395, y=205, w=100, h=54, cls='lime', pad=6, lsize=12)

    n('mod', 'Module directory — fw.drv.sht3x', x=30, y=300, w=470, h=600, kind='container')
    files = [('f_yaml', 'module.yaml', 'manifest: provides sht3x_api · requires i2c_bus + clock', 0),
             ('f_src', 'include/  src/', 'sht3x.h / sht3x.c: the driver code', 0),
             ('f_req', 'requirements.yaml', 'what the driver must do, with requirement ids', 0),
             ('f_plan', 'testplan.yaml', 'test cases traced to requirements', 0),
             ('f_test', 'test/host  +  fakes/', 'host tests against fake i2c and fake clock', 0),
             ('f_facets', 'facets/', 'authored views: measure flow, test setup', 0),
             ('f_readme', 'README.md', 'intent, usage, limits', 0),
             ('f_lock', 'module.lock.json', 'generated: file hashes, module hash, closure hash', 1),
             ('f_trav', 'traveler.json', 'generated: verification records + block approvals', 1)]
    for i, (id_, lab, sub, gen) in enumerate(files):
        n(id_, lab, sub, x=52, y=342 + i * 62, w=426, h=52, cls='stone', parent='mod', align='left',
          mono_label=True, lsize=12, pad=14, gen=bool(gen))

    # centre flow
    cx = 570
    n('h1', 'Hash every file', 'one digest per file in the module directory', x=cx, y=250, w=300, h=50,
      cls='lime')
    n('h2', 'Module hash', 'digest of all file hashes', x=cx, y=330, w=300, h=50, cls='lime')
    n('h3', 'Closure hash', "own hash + required modules' closures\n(fw.hal.i2c, fw.hal.clock)",
      x=cx, y=410, w=300, h=62, cls='lime')
    n('dec', 'Closure matches\ntraveler record', x=560, y=505, w=320, h=120, kind='diamond',
      cls='neutral', lsize=12)
    n('stale', 'Stale', 'closure differs from the record (or no record yet)', x=cx, y=665, w=300,
      h=50, cls='amber')
    n('run', 'Run verify env (host / target)', 'host: fakes on this machine\ntarget: dev unit on the bench',
      x=cx, y=745, w=300, h=62, cls='neutral')
    n('rec', 'Write new traveler record', 'closure hash + result + environment', x=cx, y=836, w=300,
      h=56, cls='neutral')
    n('ok', 'Verified — skip tests', 'nothing changed: no re-test', x=950, y=535, w=200, h=60,
      cls='sage', pad=10)
    n('note', '', "Change in fw.hal.i2c ⇒ every dependant's closure changes ⇒ they show stale",
      x=930, y=390, w=220, h=100, cls='note', ssize=11.5, pad=12, scolor=TEXT)

    # block review
    n('br', 'Block review', x=1180, y=110, w=400, h=740, kind='container')
    steps = [('b1', 'Agent edits a facet node', 'a worker changes one block via devkit_upsert_facet', 'sand'),
             ('b2', 'Node hash changes', 'each facet node is hashed; the stored approval no longer matches', 'neutral'),
             ('b3', "Block shows 'changed'", 'the viewer flags it; unchanged blocks keep their approval', 'amber'),
             ('b4', 'Human approves', 'only a human can approve: viewer or CLI', 'sage'),
             ('b5', 'Approval stored in traveler.json', 'bound to the node hash', 'stone')]
    for i, (id_, lab, sub, c) in enumerate(steps):
        n(id_, lab, sub, x=1210, y=160 + i * 140, w=340, h=80, cls=c, parent='br',
          gen=(id_ == 'b5'))
    blabels = ['re-hashed', '≠ stored approval', 'reviewer sees the diff', 'recorded']
    for i, lab in enumerate(blabels):
        e('b%d' % (i + 1), 'b%d' % (i + 2), lab, s=('b', None), t=('t', None))

    # portability
    n('port', 'Portability', x=30, y=950, w=1550, h=125, kind='container')
    ps = [('p1', 'Copy the module directory', 'plus the interface modules it requires', 'neutral'),
          ('p2', 'New product wires the interfaces', "its composition root injects i2c + clock", 'amber'),
          ('p3', 'Host records still valid', 'same closure, so the traveler records still match', 'sage'),
          ('p4', 'New hardware env starts unverified', 'target tests must run once on the new bench', 'amber')]
    for i, (id_, lab, sub, c) in enumerate(ps):
        n(id_, lab, sub, x=55 + i * 390, y=995, w=330, h=60, cls=c, parent='port')
        if i:
            e('p%d' % i, id_, s=('r', None), t=('l', None))

    # edges
    e('prod', 'i2c', "injected by the product's\ncomposition root", s=('b', 330), t=('t', 330), lt=.5)
    e('prod', 'clock', s=('b', 445), t=('t', 445))
    e('f_yaml', 'i2c', 'requires i2c_bus', s=('t', 330), t=('b', 330), lt=.69)
    e('f_yaml', 'clock', 'requires clock', s=('t', 445), t=('b', 445), lt=.69)
    e('mod', 'h1', s=('r', 318), t=('l', 275), via=[(528, 318), (528, 275)])
    e('h1', 'h2', s=('b', None), t=('t', None))
    e('h2', 'h3', s=('b', None), t=('t', None))
    e('h3', 'dec', s=('b', None), t=('t', None))
    e('h3', 'f_lock', 'writes', s=('l', 440), t=('r', 802), via=[(545, 440), (545, 802)], lt=.5)
    e('h3', 'note', s=('r', 440), t=('l', 440), arrow=False, dashed=True)
    e('dec', 'ok', 'yes', s=('r', None), t=('l', None), color=ACC['sage'])
    e('dec', 'stale', 'no', s=('b', None), t=('t', None), color=ACC['amber'])
    e('stale', 'run', s=('b', None), t=('t', None))
    e('run', 'rec', s=('b', None), t=('t', None))
    e('rec', 'f_trav', 'append', s=('l', 864), t=('r', 864), lt=.45)
    e('rec', 'ok', 're-verified', s=('r', 864), t=('b', 1050), via=[(1050, 864)], lt=.7,
      color=ACC['sage'])
    return d


# =============================================================== DIAGRAM 3
def diagram_tiers():
    d = Diagram('tiers', 'Three tiers, each its own repo', 1320, 560)
    n, e = d.n, d.e
    n('title', 'Three tiers — each becomes its own repository', x=30, y=18, w=900, h=36, kind='text',
      size=24, bold=True)
    n('subtitle', 'Dependencies point left. Today they are folders of one workspace.', x=32, y=56, w=900,
      h=22, kind='text', size=14, color=SUB)
    n('dk', 'Dev kit  (devkit/)', x=30, y=110, w=420, h=410, kind='container')
    n('found', 'Software engineering foundation', 'How we build: standards, rules, schemas. Owner instructions land here.',
      x=55, y=150, w=370, h=120, cls='mint', parent='dk')
    n('plat', 'Platform', 'Engine (CLI, HTTP API, MCP), viewer, dev tools. Applies the foundation.',
      x=55, y=300, w=370, h=120, cls='lime', parent='dk')
    n('inst', 'Installed once per computer', 'Claude Code runs off it for every project.',
      x=55, y=440, w=370, h=60, cls='note', parent='dk', lsize=12, ssize=11, pad=8)
    n('core', 'Core  (core/)', 'A framework for doing a kind of work, e.g. the firmware HAL, drivers, scheduler, ports. No mission.',
      x=520, y=230, w=330, h=150, cls='lime')
    n('prj', 'Projects  (projects/)', x=920, y=110, w=370, h=410, kind='container')
    n('p1', 'thermo-alarm', 'The mission: logic, configuration, composition root.', x=945, y=150, w=320, h=110,
      cls='amber', parent='prj')
    n('p2', 'next project', 'May share the same core, or use none.', x=945, y=300, w=320, h=110,
      cls='amber', parent='prj', dash='5 4')
    e('found', 'plat', 'applied by', s=('b', 240), t=('t', 240), lt=.5)
    e('core', 'dk', 'runs off', s=('l', 305), t=('r', 305), lt=.5)
    e('p1', 'core', 'uses', s=('l', 205), t=('r', 270), via=[(885, 205), (885, 270)], lt=.3)
    e('p2', 'core', 'uses', s=('l', 355), t=('r', 340), via=[(885, 355), (885, 340)], lt=.3, dashed=True)
    return d


# =============================================================== DIAGRAM 4
def diagram_devkit_flow():
    d = Diagram('devkit-flow', 'How the Dev Kit works, end to end', 1500, 800)
    n, e = d.n, d.e
    n('title', 'Dev kit architecture overview', x=30, y=18, w=900, h=36, kind='text',
      size=26, bold=True)
    n('subtitle', 'The director picks which repos to install and import (WAY-15). Each repo keeps its own work.',
      x=32, y=58, w=1000, h=22, kind='text', size=14, color=SUB)
    n('claude', 'Claude Code', 'Director: hosts the hub; installs and imports only the repos the work needs.',
      x=40, y=130, w=280, h=100, cls='sand')
    n('hub', 'Hub', 'Web viewer, hosted on a private network only.', x=40, y=300, w=280, h=110, cls='lime')
    n('engine', 'Engine', 'MCP server, HTTP API, CLI.', x=40, y=470, w=280, h=100, cls='lime')
    n('imp', '1. Import what the work needs (each optional)', x=400, y=110, w=420, h=500, kind='container')
    n('dk', 'Dev kit repo (optional)', 'Import it to see its own docs, rules, work items and progress.',
      x=425, y=150, w=370, h=120, cls='mint', parent='imp')
    n('core', 'Core platform repo (optional)', 'All submodules, main branch. Sets the structure every project on it needs (LAY-11).',
      x=425, y=320, w=370, h=120, cls='mint', parent='imp')
    n('prj', 'Project repos', 'One mission each. They run off the dev kit, and a core if they use one.',
      x=425, y=480, w=370, h=100, cls='amber', parent='imp')
    n('keeps', '2. Each repo keeps its own (WRK-13)', x=900, y=110, w=570, h=290, kind='container')
    for i, (lab, sub) in enumerate([('Work items', 'what to do'), ('Progress', 'what is done'),
                                    ('Saved context', 'what was decided')]):
        n('k%d' % i, lab, sub, x=925 + i * 180, y=170, w=165, h=100, cls='stone', parent='keeps')
    n('keepnote', 'Importing a repo brings its work with it.', x=925, y=300, w=520, h=60,
      cls='note', parent='keeps', lsize=12, pad=10)
    n('static', 'Static web package', 'Without the hub, each repo generates its own pages to browse offline (WAY-11).',
      x=900, y=470, w=570, h=110, cls='stone')
    n('agents', '3. Agents work through the hub and the engine', x=400, y=650, w=1070, h=120,
      kind='container')
    n('dir', 'Director', 'Plans and decides with the owner (WAY-10).', x=425, y=690, w=520, h=64,
      cls='sand', parent='agents', lsize=12.5, ssize=10.5)
    n('wrk', 'Workers', 'Build, test and fix one item each.', x=1000, y=690, w=445, h=64,
      cls='sand', parent='agents', lsize=12.5, ssize=10.5)
    e('claude', 'hub', 'hosts', s=('b', 180), t=('t', 180))
    e('hub', 'engine', 'serves', s=('b', 180), t=('t', 180), cls='read')
    e('hub', 'imp', 'import', s=('r', 355), t=('l', 355), cls='read')
    e('imp', 'keeps', 'each repo', s=('r', 255), t=('l', 255), cls='write', dashed=True)
    e('keeps', 'static', 'no hub: generate', s=('b', 1185), t=('t', 1185), cls='write', dashed=True)
    e('dir', 'wrk', 'assigns', s=('r', 722), t=('l', 722))
    e('agents', 'engine', 'MCP / API', s=('l', 710), t=('b', 180), via=[(180, 710)], cls='read', lt=.3)
    return d


# =============================================================== DIAGRAM 5
def diagram_affected_tests():
    d = Diagram('change-impact', 'Change impact analysis and selective re-verification (TST-9, TST-13, TST-14)', 1500, 860)
    n, e = d.n, d.e
    n('title', 'Change impact analysis: selective re-verification', x=30, y=18, w=900, h=36, kind='text', size=26, bold=True)
    n('subtitle', 'Verification keys form a dependency chain. A change invalidates its module and its dependents; all other records stand.',
      x=32, y=58, w=1000, h=22, kind='text', size=14, color=SUB)
    # layer bands (top = highest layer)
    for i, (lab, tests, y) in enumerate([('System', 'simulator run; hardware run attested by a person', 110),
                                         ('Integration', 'composition root linked with real drivers', 300),
                                         ('Unit', 'host unit tests; formal proofs (CBMC) where they earn it', 490),
                                         ('Sources', "a module's own files only", 680)]):
        n('band%d' % i, lab, x=30, y=y, w=980, h=160 if i < 3 else 130, kind='container')
        n('bandt%d' % i, tests, x=560, y=y + 8, w=440, h=20, kind='text', size=12, color=SUB, align='right')
    # system
    n('sim', 'thermo.sim', 'RERUN: key changed via app.main\nsim tests', x=60, y=150, w=280, h=100, cls='sand', parent='band0')
    n('hil', 'Hardware-in-the-loop test', 'RERUN, manual:\nresult attested by a person', x=380, y=150, w=280, h=100, cls='sand', parent='band0', dash='5 4')
    # integration
    n('main', 'thermo.app.main', 'RERUN: key(fw.drv.sht3x) changed\nintegration tests', x=60, y=340, w=280, h=100, cls='sand', parent='band1')
    n('mon', 'thermo.app.monitor', 'SKIPPED: its keys unchanged\n(uses the sensor interface only)', x=380, y=340, w=280, h=100, cls='neutral', parent='band1')
    # unit
    n('sht', 'fw.drv.sht3x', 'RERUN: own file changed\nunit 8 + formal 3', x=60, y=530, w=280, h=100, cls='amber', parent='band2')
    n('i2c', 'fw.hal.i2c', 'SKIPPED: unchanged', x=380, y=530, w=280, h=100, cls='neutral', parent='band2')
    n('iface', 'fw.iface.env_sensor', 'SKIPPED: unchanged', x=700, y=530, w=280, h=100, cls='neutral', parent='band2')
    # sources
    n('f1', 'drv.c  (edited)', x=60, y=720, w=170, h=50, cls='amber', parent='band3', lsize=12, pad=6)
    n('f2', 'drv.h', x=245, y=720, w=95, h=50, cls='neutral', parent='band3', lsize=12, pad=6)
    n('f3', 'i2c.c, i2c.h', x=380, y=720, w=280, h=50, cls='neutral', parent='band3', lsize=12, pad=6)
    n('f4', 'env_sensor.h', x=700, y=720, w=280, h=50, cls='neutral', parent='band3', lsize=12, pad=6)
    # chain edges: dependency -> dependent carries its key
    e('f1', 'sht', 'own files', s=('t', 145), t=('b', 145), cls='write', lt=.8)
    e('f3', 'i2c', 'own files', s=('t', 520), t=('b', 520), lt=.8)
    e('f4', 'iface', 'own files', s=('t', 840), t=('b', 840), lt=.8)
    e('i2c', 'sht', 'key', s=('l', 580), t=('r', 580))
    e('sht', 'main', 'new key', s=('t', 200), t=('b', 200), cls='write', lt=.8)
    e('iface', 'main', 'key', s=('t', 920), t=('r', 420), via=[(920, 475), (360, 475), (360, 420)], lt=.12)
    e('iface', 'mon', 'key', s=('t', 960), t=('r', 390), via=[(960, 390)], lt=.35)
    e('main', 'sim', 'new key', s=('t', 200), t=('b', 200), cls='write', lt=.8)
    e('main', 'hil', 'new key', s=('t', 300), t=('b', 520), via=[(300, 285), (520, 285)], cls='write', lt=.85)
    # rule panel
    n('rule', 'Verification key', x=1050, y=110, w=420, h=330, kind='container')
    n('formula', 'key(M) = hash of', "M's own files\n+ key of each module M uses directly\n+ test env identity (toolchain image)\n+ build flags",
      x=1070, y=150, w=380, h=130, cls='mint', parent='rule')
    n('chain', 'Chained by module, not by file', 'An upper layer holds only the keys of the modules right below it, never their source files. A change travels up one link at a time.',
      x=1070, y=300, w=380, h=120, cls='note', parent='rule', lsize=13, ssize=11.5, pad=10)
    n('loop', 'Execution modes', x=1050, y=470, w=420, h=200, kind='container')
    n('dev', 'tools/check.sh', 'Incremental: modules whose key changed (TST-13).', x=1070, y=510, w=380, h=64, cls='lime', parent='loop', lsize=12.5, ssize=11)
    n('full', 'check.sh --full', 'Full regression: release routine or a disputed record (TST-12).', x=1070, y=590, w=380, h=64, cls='stone', parent='loop', lsize=12.5, ssize=11)
    n('legend', 'amber: changed  ·  sand: rerun', x=1050, y=690, w=420, h=22, kind='text', size=12, color=SUB)
    n('legend2', 'grey: skipped, last pass kept  ·  dashed: manual', x=1050, y=712, w=420, h=22, kind='text', size=12, color=SUB)
    return d


def main():
    for d in (diagram_architecture(), diagram_trust(), diagram_devkit_flow(), diagram_affected_tests()):
        emit(d)
        print('wrote', d.name, len(d.nodes), 'nodes', len(d.edges), 'edges')
    tiers = diagram_tiers()
    emit(tiers, os.path.join(HERE, '..', '..', 'foundation', 'layers'))
    print('wrote', tiers.name, '(foundation/layers)', len(tiers.nodes), 'nodes', len(tiers.edges), 'edges')


if __name__ == '__main__':
    main()
