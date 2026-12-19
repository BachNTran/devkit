// ELK layout: positions for every block, groups wrap their members, edge-free containers are packed.
import { describe, expect, it } from 'vitest';
import type { FacetView } from '../types';
import { layoutFacet } from './layout';

const node = (id: string, kind = 'step', group?: string) => ({ id, kind, label: id.toUpperCase(), hash: '', review: 'n/a' as const, ...(group ? { group } : {}) });

describe('layout', () => {
  it('places every block and routes every edge, left to right', async () => {
    const f: FacetView = { id: 'f1', viewpoint: 'runtime', title: 'T', derived: false, direction: 'RIGHT',
      nodes: [node('a'), node('b'), node('c')], edges: [{ id: 'e1', from: 'a', to: 'b', kind: 'flow' }, { id: 'e2', from: 'b', to: 'c', kind: 'flow' }] };
    const L = await layoutFacet(1, 'm', f, 'RIGHT', 1.6);
    expect([...L.nodes.keys()].sort()).toEqual(['a', 'b', 'c']);
    expect(L.nodes.get('a')!.x).toBeLessThan(L.nodes.get('b')!.x);
    expect(L.edges.get('e1')!.points!.length).toBeGreaterThanOrEqual(2);
  });

  it('a group holds its members inside it', async () => {
    const f: FacetView = { id: 'f2', viewpoint: 'runtime', title: 'T', derived: false, direction: 'RIGHT',
      nodes: [node('g', 'group'), node('a', 'step', 'g'), node('b', 'step', 'g'), node('c')],
      edges: [{ id: 'e1', from: 'a', to: 'c', kind: 'flow' }] };
    const L = await layoutFacet(1, 'm', f, 'RIGHT', 1.6);
    const g = L.nodes.get('g')!, a = L.nodes.get('a')!;
    expect(a.parent).toBe('g');
    expect(a.x + a.w).toBeLessThanOrEqual(g.w);
    expect(a.y + a.h).toBeLessThanOrEqual(g.h);
  });

  it('authored positions win when every block has one', async () => {
    const f: FacetView = { id: 'f3', viewpoint: 'runtime', title: 'T', derived: false, direction: 'RIGHT',
      nodes: [node('a'), node('b')], edges: [], layout: { a: { x: 0, y: 0 }, b: { x: 400, y: 100 } } };
    const L = await layoutFacet(1, 'm', f, 'RIGHT', 1.6);
    expect(L.nodes.get('b')!.x - L.nodes.get('a')!.x).toBe(400);
  });

  it('a container no edge reaches is packed into a grid, not one long rank', async () => {
    const kids = Array.from({ length: 9 }, (_, i) => node(`s${i}`, 'step', 'box'));
    const f: FacetView = { id: 'f4', viewpoint: 'system', title: 'T', derived: true, direction: 'RIGHT',
      nodes: [node('box', 'group'), ...kids, node('x'), node('y')], edges: [{ id: 'e1', from: 'x', to: 'y', kind: 'uses' }] };
    const L = await layoutFacet(1, 'm', f, 'RIGHT', 1.6);
    const xs = new Set(kids.map((k) => Math.round(L.nodes.get(k.id)!.x)));
    const ys = new Set(kids.map((k) => Math.round(L.nodes.get(k.id)!.y)));
    expect(xs.size).toBeGreaterThan(1);
    expect(ys.size).toBeGreaterThan(1);
  });
});
