// The docs tree helpers (WI-0068): search, the path to a doc, and what a drop sends to the engine.
import { describe, expect, it } from 'vitest';
import type { DocsGroup, DocsLeaf, DocsNode } from '../types';
import { dropOps, filterTree, pathTo, WORKSPACE_TOP } from './docs';

const doc = (path: string, tree: string | null, title = path): DocsLeaf => ({ kind: 'doc', path, title, module: 'm', tree });
const group = (id: string, tree: string | null, title: string, children: DocsNode[]): DocsGroup => ({ kind: 'group', id, title, tree, children });
const a = doc('a.md', 'workspace', 'Alpha'), b = doc('b.md', 'workspace', 'Beta'), r = doc('core/r.md', 'core', 'Readme');
const dev = group('dev', 'workspace', 'Development', [a, b]);
const core = group('', 'core', 'Core', [r]);
const unsorted = group('unsorted', null, 'Unsorted', [doc('u.md', null, 'Loose')]);
const docs: DocsNode[] = [dev, core, unsorted];

describe('docs tree', () => {
  it('finds the groups on the way to a doc', () => {
    expect(pathTo(docs, 'b.md')).toEqual(['workspace:dev']);
    expect(pathTo(docs, 'core/r.md')).toEqual(['core:']);
    expect(pathTo(docs, 'nope.md')).toBeNull();
  });
  it('search keeps matching docs and every doc of a matching group', () => {
    expect(filterTree(docs, 'beta')).toEqual([{ ...dev, children: [b] }]);
    expect(filterTree(docs, 'core')).toEqual([core]);
    expect(filterTree(docs, '  ')).toBe(docs);
  });
  it('a drop becomes engine operations, index counted without the moved row', () => {
    const from = { tree: 'workspace', parent: 'dev' };
    expect(dropOps(docs, { kind: 'doc', path: 'a.md', from }, from, null)).toEqual([{ op: 'move', tree: 'workspace', doc: 'a.md', parent: 'dev', index: undefined }]);
    expect(dropOps(docs, { kind: 'doc', path: 'b.md', from }, from, a)).toEqual([{ op: 'move', tree: 'workspace', doc: 'b.md', parent: 'dev', index: 0 }]);
    // to another tree: placed there first, then taken out of the old one
    expect(dropOps(docs, { kind: 'doc', path: 'a.md', from }, { tree: 'core', parent: '' }, r)).toEqual([
      { op: 'move', tree: 'core', doc: 'a.md', parent: '', index: 0 }, { op: 'remove', tree: 'workspace', doc: 'a.md' }]);
    // to Unsorted: out of its tree; from Unsorted to Unsorted: nothing
    expect(dropOps(docs, { kind: 'doc', path: 'a.md', from }, { tree: null, parent: 'unsorted' })).toEqual([{ op: 'remove', tree: 'workspace', doc: 'a.md' }]);
    expect(dropOps(docs, { kind: 'doc', path: 'u.md', from: { tree: null, parent: 'unsorted' } }, { tree: null, parent: 'unsorted' })).toEqual([]);
    expect(dropOps(docs, { kind: 'group', tree: 'workspace', id: 'dev', from: WORKSPACE_TOP }, WORKSPACE_TOP, unsorted)).toEqual([{ op: 'move', tree: 'workspace', group: 'dev', parent: '', index: 1 }]);
    expect(dropOps(docs, { kind: 'group', tree: 'workspace', id: 'dev', from: WORKSPACE_TOP }, { tree: 'core', parent: '' })).toMatch(/own tree/);
    expect(dropOps(docs, { kind: 'group', tree: 'workspace', id: 'dev', from: WORKSPACE_TOP }, { tree: null, parent: 'unsorted' })).toMatch(/Unsorted/);
    expect(dropOps(docs, { kind: 'doc', path: 'a.md', from }, from, a)).toEqual([]);
  });
});
