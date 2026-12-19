#!/usr/bin/env python3
"""Check .drawio files and render SVGs to PNG previews (headless Chrome)."""
import os, sys
import xml.etree.ElementTree as ET
HERE = os.path.dirname(os.path.abspath(__file__))
NAMES = ['devkit-architecture', 'module-trust-loop']

def check(name):
    t = ET.parse(os.path.join(HERE, name + '.drawio'))
    cells = list(t.getroot().iter('mxCell'))
    ids = [c.get('id') for c in cells]
    assert len(ids) == len(set(ids)), 'duplicate ids'
    idset = set(ids)
    v = [c for c in cells if c.get('vertex') == '1']
    ed = [c for c in cells if c.get('edge') == '1']
    for c in ed:
        assert c.get('source') in idset and c.get('target') in idset, c.get('id')
    for c in cells:
        if c.get('parent'):
            assert c.get('parent') in idset, c.get('id')
    ET.parse(os.path.join(HERE, name + '.svg'))
    print('%s: cells=%d vertices=%d edges=%d unique-ids ok, endpoints ok, parents ok, svg parses'
          % (name, len(cells), len(v), len(ed)))

def render(clips=None):
    from playwright.sync_api import sync_playwright
    os.makedirs(os.path.join(HERE, 'preview'), exist_ok=True)
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        for name in NAMES:
            svg = os.path.join(HERE, name + '.svg')
            import re
            m = re.search(r'viewBox="0 0 (\d+) (\d+)"', open(svg).read())
            W, H = int(m.group(1)), int(m.group(2))
            pg = b.new_page(viewport={'width': W, 'height': H})
            pg.goto('file://' + svg)
            pg.screenshot(path=os.path.join(HERE, 'preview', name + '.png'))
            pg2 = b.new_page(viewport={'width': W, 'height': H}, device_scale_factor=2)
            pg2.goto('file://' + svg)
            for i, (x, y, w, h) in enumerate((clips or {}).get(name, [])):
                pg2.screenshot(path=os.path.join(HERE, 'preview', '%s-zoom%d.png' % (name, i)),
                               clip={'x': x, 'y': y, 'width': w, 'height': h})
        b.close()

if __name__ == '__main__':
    for n in NAMES:
        check(n)
    clips = {}
    if len(sys.argv) > 1 and sys.argv[1] == 'zoom':
        clips = {'devkit-architecture': [(0, 0, 850, 650), (850, 0, 850, 650), (0, 600, 850, 610), (850, 600, 850, 610)],
                 'module-trust-loop': [(0, 0, 800, 550), (800, 0, 800, 550), (0, 550, 800, 550), (800, 550, 800, 550)]}
    render(clips)
    print('rendered')
