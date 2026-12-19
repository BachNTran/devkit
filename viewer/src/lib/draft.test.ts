// Draft ops (SPEC §3.2, DIA-9, DIA-12): the viewer only ever writes ops; the facet never changes.
import { describe, expect, it } from 'vitest';
import type { FacetView } from '../types';
import {
  addEdge, addNode, draftSize, editNode, emptyDraft, mergeDraft, moveMark, moveNode, nextMarkId, removeEdge, removeMark, removeNode,
  resizeMark, restoreEdge, restoreNode, upsertMark, MIN_MARK,
} from './draft';

const facet = (): FacetView => ({
  id: 'runtime', viewpoint: 'runtime', title: 'Runtime', derived: false, direction: 'RIGHT',
  nodes: [
    { id: 'a', kind: 'step', label: 'A', hash: 'h1', review: 'approved' },
    { id: 'b', kind: 'step', label: 'B', hash: 'h2', review: 'approved' },
  ],
  edges: [{ id: 'e1', from: 'a', to: 'b', kind: 'flow' }],
});

describe('draft ops', () => {
  it('adds a block with a fresh id and keeps the facet untouched', () => {
    const f = facet();
    const { draft, id } = addNode(f, emptyDraft('runtime'), { x: 10.4, y: 20.6 }, 'New');
    expect(id).toBe('d-1');
    expect(draft.nodes).toEqual([{ op: 'add', id: 'd-1', kind: 'step', label: 'New', x: 10, y: 21 }]);
    expect(addNode(f, draft, { x: 0, y: 0 }).id).toBe('d-2');
    expect(f.nodes).toHaveLength(2);
  });

  it('edits: an add op is patched in place; a real block gets one edit op; a no-op edit is dropped', () => {
    const f = facet();
    let d = addNode(f, emptyDraft('runtime'), { x: 0, y: 0 }).draft;
    d = editNode(f, d, 'd-1', { label: 'Renamed', text: 'why' });
    expect(d.nodes).toEqual([expect.objectContaining({ op: 'add', id: 'd-1', label: 'Renamed', text: 'why' })]);
    d = editNode(f, d, 'a', { label: 'A2' });
    d = editNode(f, d, 'a', { text: 'more' });
    expect(d.nodes.filter((o) => o.id === 'a')).toEqual([{ op: 'edit', id: 'a', label: 'A2', text: 'more' }]);
    d = editNode(f, d, 'a', { label: 'A', text: ' ' });
    expect(d.nodes.some((o) => o.id === 'a')).toBe(false);
  });

  it('removes: a draft block disappears with its draft links; a real block gets a remove op and can be kept', () => {
    const f = facet();
    let { draft: d } = addNode(f, emptyDraft('runtime'), { x: 0, y: 0 });
    d = addEdge(f, d, 'd-1', 'a').draft;
    d = removeNode(f, d, 'd-1');
    expect(d.nodes).toEqual([]);
    expect(d.edges).toEqual([]);
    d = removeNode(f, d, 'b');
    expect(d.nodes).toEqual([{ op: 'remove', id: 'b' }]);
    const m = mergeDraft(f, d);
    expect(m.nodes.find((n) => n.id === 'b')!.draft).toBe('removed');
    expect(restoreNode(d, 'b').nodes).toEqual([]);
  });

  it('links: no self links, no duplicates; real links are removed by op and restored', () => {
    const f = facet();
    const d0 = emptyDraft('runtime');
    expect(addEdge(f, d0, 'a', 'a').id).toBeNull();
    expect(addEdge(f, d0, 'a', 'b').id).toBeNull(); // e1 already links them
    const r = addEdge(f, d0, 'b', 'a');
    expect(r.draft.edges).toEqual([{ op: 'add', id: 'de-1', from: 'b', to: 'a', kind: 'flow' }]);
    let d = removeEdge(f, r.draft, 'e1');
    expect(mergeDraft(f, d).edges.find((e) => e.id === 'e1')!.draft).toBe('removed');
    d = restoreEdge(d, 'e1');
    d = removeEdge(f, d, 'de-1');
    expect(draftSize(d)).toBe(0);
  });

  it('merge: added blocks carry their place, edited ones their new label and text', () => {
    const f = facet();
    let d = addNode(f, emptyDraft('runtime'), { x: 5, y: 6 }, 'C').draft;
    d = moveNode(d, 'd-1', { x: 50, y: 60 });
    d = editNode(f, d, 'a', { label: 'A2', text: 't' });
    const m = mergeDraft(f, d);
    expect(m.nodes.find((n) => n.id === 'd-1')).toMatchObject({ draft: 'added', at: { x: 50, y: 60 }, label: 'C' });
    expect(m.nodes.find((n) => n.id === 'a')).toMatchObject({ draft: 'edited', label: 'A2', draftText: 't' });
    expect(mergeDraft(f, null)).toEqual({ nodes: f.nodes, edges: f.edges });
  });

  it('sketch marks: numbered, upserted with rounded coordinates, counted, removed', () => {
    let d = emptyDraft('overview');
    expect(nextMarkId(d)).toBe('m-1');
    d = upsertMark(d, { op: 'add', id: 'm-1', type: 'note', x: 1.6, y: 2.2, w: 170, h: 96, text: 'hi' });
    d = upsertMark(d, { op: 'add', id: 'm-2', type: 'pen', x: 0, y: 0, points: [[0.4, 0.6], [10.5, 3.2]] });
    expect(nextMarkId(d)).toBe('m-3');
    expect(d.marks![0]).toMatchObject({ x: 2, y: 2 });
    expect(d.marks![1].points).toEqual([[0, 1], [11, 3]]);
    d = upsertMark(d, { ...d.marks![0], text: 'changed' });
    expect(d.marks).toHaveLength(2);
    expect(d.marks![0].text).toBe('changed');
    expect(draftSize(d)).toBe(2);
    expect(removeMark(d, 'm-1').marks!.map((m) => m.id)).toEqual(['m-2']);
  });

  it('moving a mark shifts every coordinate; resizing keeps a minimum and moves an arrow by its ends', () => {
    const pen = { op: 'add' as const, id: 'm-1', type: 'pen' as const, x: 0, y: 0, points: [[0, 0], [10, 5]] as [number, number][] };
    expect(moveMark(pen, 3, 4)).toMatchObject({ x: 3, y: 4, points: [[3, 4], [13, 9]] });
    const arrow = { op: 'add' as const, id: 'm-2', type: 'arrow' as const, x: 0, y: 0, x2: 50, y2: 20 };
    expect(moveMark(arrow, -5, 5)).toMatchObject({ x: -5, y: 5, x2: 45, y2: 25 });
    expect(resizeMark(arrow, 'end', { x: 80, y: 0 })).toMatchObject({ x: 0, y: 0, x2: 80, y2: 0 });
    expect(resizeMark(arrow, 'start', { x: 10, y: 10 })).toMatchObject({ x: 10, y: 10, x2: 50, y2: 20 });
    const box = { op: 'add' as const, id: 'm-3', type: 'rect' as const, x: 100, y: 100, w: 50, h: 50 };
    expect(resizeMark(box, 'se', { x: 300, y: 180 })).toMatchObject({ w: 200, h: 80 });
    expect(resizeMark(box, 'se', { x: 90, y: 90 })).toMatchObject({ w: MIN_MARK, h: MIN_MARK });
    expect(resizeMark(pen, 'se', { x: 1, y: 1 })).toBe(pen);
  });
});
