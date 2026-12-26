// DIA-19 (WI-0049, WI-0062): every page and every action as one list of commands. The palette lists them, the
// keyboard runs them, `?` shows them, and the hint bar shows the ones for the selected block. One list, so the
// keys shown are always the keys that work.
import { useStore, effectiveReview, approvalKey, draftKey } from '../store';
import { drillTarget } from './model';
import { goItem } from './actions';
import { sibling } from './related';
import { LIVE, postChecksRequest } from './source';
import { mergeDraft, normDraft } from './draft';

export type Group = 'Block' | 'Navigate' | 'Pages' | 'Panels' | 'Releases';
export interface Command {
  id: string;
  title: string;
  group: Group;
  /** keys as typed: 'a', 'g d' (g then d), '?', 'Enter' */
  keys?: string[];
  /** shown in the palette and hint bar */
  hint?: string;
  /** a title without the block's name, for the keys overlay */
  short?: string;
  run: () => void;
}

const S = () => useStore.getState();

/** The selected block as the store sees it, with what can be done to it. */
export function selection() {
  const s = S();
  const ix = s.ix;
  if (!ix || !s.selected) return null;
  const mod = ix.model.modules[s.module];
  const facet = mod?.facets.find((f) => f.id === s.facet);
  if (!mod || !facet) return null;
  const local = s.drafts[draftKey(mod.id, facet.id)];
  const node = mergeDraft(facet, local !== undefined ? local : normDraft(facet.draft)).nodes.find((n) => n.id === s.selected);
  if (!node) return null;
  const real = facet.nodes.find((n) => n.id === node.id);
  const review = real ? effectiveReview(s.approvals, mod.id, facet, real) : 'n/a';
  const key = approvalKey(mod.id, facet.id, node.id);
  return {
    mod, facet, node, real,
    canApprove: !!real && (review === 'changed' || review === 'new'),
    // live: revoke any approval in the engine (passcode, SPEC §4.10); static: undo one given in this browser
    canRevert: !!real && (LIVE ? review === 'approved' : !!s.approvals[key] && real.review !== 'approved'),
    open: real ? drillTarget(ix, real, mod.id).view : null,
  };
}

/** Blocks of the current view in reading order (left to right for RIGHT flows, top to bottom for DOWN). */
function blocksInOrder(): string[] {
  const s = S();
  const facet = s.ix?.model.modules[s.module]?.facets.find((f) => f.id === s.facet);
  const down = facet?.direction === 'DOWN';
  const els = [...document.querySelectorAll<HTMLElement>('[data-testid="canvas"] .react-flow__node:not(.react-flow__node-fgroup)')];
  return els
    .map((e) => ({ id: e.dataset.id!, r: e.getBoundingClientRect() }))
    .sort((a, b) => (down ? a.r.top - b.r.top || a.r.left - b.r.left : a.r.left - b.r.left || a.r.top - b.r.top))
    .map((x) => x.id);
}

function step(d: 1 | -1) {
  const s = S();
  if (s.page) return;
  const ids = blocksInOrder();
  if (!ids.length) return;
  const i = s.selected ? ids.indexOf(s.selected) : -1;
  const next = ids[i < 0 ? (d > 0 ? 0 : ids.length - 1) : (i + d + ids.length) % ids.length];
  s.select(next);
  s.focusNode(next);
}

function rootFacet(vp: string) {
  const ix = S().ix!;
  return ix.model.modules[ix.root]?.facets.find((f) => f.viewpoint === vp || f.id === vp)?.id ?? '';
}

/** `all`: also list the block keys when nothing is selected (the keys overlay shows every key). */
export function buildCommands(all = false): Command[] {
  const s = S();
  const ix = s.ix;
  if (!ix) return [];
  const sel = selection();
  const mod = ix.model.modules[s.module];
  const facet = mod?.facets.find((f) => f.id === s.facet);
  const out: Command[] = [];

  // ---- the selected block
  if (sel) {
    if (sel.open) out.push({ id: 'open', title: `Open ${sel.node.label}`, short: 'Open the block', group: 'Block', keys: ['Enter', 'l'], run: () => S().navigate(sel.open!) });
    if (sel.canApprove) out.push({ id: 'approve', title: `Approve “${sel.node.label}”`, short: 'Approve the block', group: 'Block', keys: ['a'], hint: LIVE && !s.approver ? 'needs passcode' : 'human only', run: () => S().approve(sel.mod.id, sel.facet.id, sel.real!) });
    if (sel.canRevert) out.push({ id: 'unapprove', title: `Revert approval of “${sel.node.label}”`, short: 'Revert its approval', group: 'Block', keys: ['u'], run: () => S().unapprove(sel.mod.id, sel.facet.id, sel.node.id) });
    if (sel.real) {
      out.push({ id: 'request', title: `Request work on “${sel.node.label}”…`, short: 'Request agent work…', group: 'Block', keys: ['r'], hint: 'a sentence becomes a work item', run: () => S().set({ dialog: { kind: 'ask', module: sel.mod.id, facet: sel.facet.id, block: sel.node.id, label: sel.node.label } }) });
      out.push({ id: 'feedback', title: `Leave feedback on “${sel.node.label}”…`, short: 'Leave feedback…', group: 'Block', keys: ['m'], run: () => S().set({ dialog: { kind: 'feedback', module: sel.mod.id, facet: sel.facet.id, block: sel.node.id, label: sel.node.label } }) });
    }
    out.push({ id: 'menu', title: 'All actions on this block (menu)', short: 'All actions (menu)', group: 'Block', keys: ['.'], run: () => openMenu() });
  } else {
    if (mod) out.push({ id: 'request', title: `Request work on ${facet ? `${mod.title} · ${facet.title}` : mod.title}…`, short: 'Request agent work…', group: 'Block', keys: ['r'], run: () => S().set({ dialog: { kind: 'ask', module: mod.id, facet: facet?.id, label: facet ? `${mod.title} · ${facet.title}` : mod.title } }) });
    if (all) {
      const first = () => S().say('Select a block first (j)', 'warn');
      out.push(
        { id: 'open', title: 'Open the block', group: 'Block', keys: ['Enter', 'l'], run: first },
        { id: 'approve', title: 'Approve the block', group: 'Block', keys: ['a'], run: first },
        { id: 'unapprove', title: 'Revert its approval', group: 'Block', keys: ['u'], run: first },
        { id: 'feedback', title: 'Leave feedback…', group: 'Block', keys: ['m'], run: first },
        { id: 'menu', title: 'All actions (menu)', group: 'Block', keys: ['.'], run: first },
      );
    }
  }
  out.push({ id: 'note', title: 'Note: point at things, then write to the director', short: 'Note: point at things, then write', group: 'Block', keys: ['n'], run: () => S().set({ hubNote: S().hubNote ? null : 'pick', menu: null }) });

  // ---- moving around
  out.push({ id: 'next', title: 'Next block', group: 'Navigate', keys: ['j'], run: () => step(1) });
  out.push({ id: 'prev', title: 'Previous block', group: 'Navigate', keys: ['k'], run: () => step(-1) });
  if (mod?.parent) out.push({ id: 'up', title: 'Up to the parent module', group: 'Navigate', keys: ['h', 'Backspace'], run: () => S().navigate({ module: mod.parent!, facet: '' }) });
  if (mod?.children.length) out.push({ id: 'down', title: 'Down into the first module inside', group: 'Navigate', keys: ['o'], run: () => S().navigate({ module: mod.children[0], facet: '' }) });
  const nextSib = mod ? sibling(ix, mod.id, 1) : undefined;
  if (nextSib && mod) {
    out.push({ id: 'sib-next', title: 'Next module beside this one', group: 'Navigate', keys: ['J'], run: () => S().navigate({ module: sibling(ix, mod.id, 1)!, facet: '' }) });
    out.push({ id: 'sib-prev', title: 'Previous module beside this one', group: 'Navigate', keys: ['K'], run: () => S().navigate({ module: sibling(ix, mod.id, -1)!, facet: '' }) });
  }
  if (mod && mod.facets.length > 1) {
    out.push({ id: 'facet-next', title: 'Next facet', group: 'Navigate', keys: [']'], run: () => facetStep(1) });
    out.push({ id: 'facet-prev', title: 'Previous facet', group: 'Navigate', keys: ['['], run: () => facetStep(-1) });
  }
  out.push({ id: 'fit', title: 'Fit the diagram', group: 'Navigate', keys: ['f'], run: () => S().fit() });
  out.push({ id: 'search', title: 'Search and commands', group: 'Navigate', keys: ['/', 'Ctrl K'], run: () => S().set({ palette: true }) });
  out.push({ id: 'keys', title: 'Show all keys', group: 'Navigate', keys: ['?'], run: () => S().set({ keys: !S().keys }) });

  // ---- pages (g then a letter)
  const page = (p: 'docs' | 'releases' | 'devkit' | 'backlog' | 'analysis') => () => S().set({ page: p, menu: null, panel: null });
  out.push({ id: 'go-root', title: 'Go to the workspace', group: 'Pages', keys: ['g g'], run: () => S().navigate({ module: ix.root, facet: '' }) });
  out.push({ id: 'go-system', title: 'Go to System', group: 'Pages', keys: ['g s'], run: () => S().navigate({ module: ix.root, facet: rootFacet('system') }) });
  out.push({ id: 'go-work', title: 'Go to Work', group: 'Pages', keys: ['g w'], run: () => S().navigate({ module: ix.root, facet: rootFacet('work') }) });
  out.push({ id: 'go-docs', title: 'Go to Docs', group: 'Pages', keys: ['g d'], run: page('docs') });
  out.push({ id: 'go-releases', title: 'Go to Releases', group: 'Pages', keys: ['g r'], run: page('releases') });
  out.push({ id: 'go-backlog', title: 'Go to Review (done work not seen yet)', group: 'Pages', keys: ['g b'], run: page('backlog') });
  out.push({ id: 'go-analysis', title: 'Go to Analysis (usage and cost)', group: 'Pages', keys: ['g a'], run: page('analysis') });
  out.push({ id: 'go-devkit', title: 'Go to Dev kit', group: 'Pages', keys: ['g k'], run: page('devkit') });

  // ---- panels
  const panel = (p: 'progress' | 'agents' | 'chat' | 'attention') => () => S().set({ panel: S().panel === p ? null : p, menu: null });
  out.push({ id: 'progress', title: 'Open or close Progress', group: 'Panels', keys: ['p'], run: panel('progress') });
  out.push({
    id: 'chat', title: 'Open or close the director chat', group: 'Panels', keys: ['c'],
    run: () => (S().chat ? panel('chat')() : S().say('Chat needs the live hub', 'warn')),
  });
  out.push({
    id: 'attention', title: 'Open or close Needs you (what waits on you)', group: 'Panels', keys: ['i'],
    run: () => (S().attention ? panel('attention')() : S().say('Needs you needs the live hub', 'warn')),
  });
  if (s.agents) out.push({ id: 'agents', title: 'Open or close Agents', group: 'Panels', run: panel('agents') });
  out.push({
    id: 'run-checks', title: 'Ask the director to run the checks', group: 'Panels', hint: 'queues a request; result on Releases',
    run: () => void runChecks(mod?.id, facet?.id),
  });

  // ---- releases
  for (const r of [...ix.model.work.releases].reverse()) {
    out.push({ id: `release:${r.id}`, title: `Release ${r.id} · ${r.title}`, group: 'Releases', hint: r.status, run: () => S().set({ page: 'releases', release: r.id, menu: null, panel: null }) });
  }
  return out;
}

/** SPEC §4.12: queue a checks run for the director (the hub never runs them itself); the result shows on Releases. */
export function runChecks(module?: string, facet?: string): Promise<void> {
  if (!LIVE) return Promise.resolve(S().say('Running checks needs the live hub', 'warn'));
  return postChecksRequest({ module, facet })
    .then((r) => S().say(r.queued ? 'Asked the director to run the checks' : 'A checks run is already waiting for the director'))
    .catch((e) => S().say(String(e?.message ?? e), 'err'));
}

function facetStep(d: 1 | -1) {
  const s = S();
  const m = s.ix?.model.modules[s.module];
  if (!m?.facets.length) return;
  const i = m.facets.findIndex((f) => f.id === s.facet);
  const n = (i + d + m.facets.length) % m.facets.length;
  s.navigate({ module: m.id, facet: m.facets[n].id });
}

/** The right-click menu of the selected block, opened from the keyboard. */
export function openMenu() {
  const s = S();
  const el = s.selected ? document.querySelector(`.react-flow__node[data-id="${CSS.escape(s.selected)}"]`) : null;
  const cv = document.querySelector('[data-testid="canvas"]');
  const r = (el ?? cv)?.getBoundingClientRect();
  if (r) s.set({ menu: el ? { x: r.left + r.width / 2, y: r.top + r.height / 2, on: 'node', id: s.selected! } : { x: r.left + r.width / 2, y: r.top + r.height / 2, on: 'pane' } });
}

/** Run the command bound to a typed key sequence ('a', 'g d'); true if one ran. */
export function runKey(seq: string): boolean {
  const c = buildCommands().find((x) => x.keys?.includes(seq));
  if (!c) return false;
  c.run();
  return true;
}

export { goItem };
