// Right-click menu and the two small dialogs it opens (DIA-10: actions live here, not on blocks).
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowUpRight, Bot, Check, Copy, MessageSquarePlus, Pencil, Plus, RotateCcw, ShieldCheck, Trash2, X,
} from 'lucide-react';
import { useStore, useCurrent, useDraft, effectiveReview, useLive } from '../store';
import { mergeDraft, editNode, removeNode, restoreNode, removeEdge, restoreEdge, removeMark, upsertMark, type DNode } from '../lib/draft';
import { drillTarget } from '../lib/model';
import { addBlockAt } from '../lib/actions';
import { copyText } from '../lib/hooks';
import { approverEnter, postAsk } from '../lib/source';
import { safeStorage } from '../lib/hooks';
import { Button } from './bits';

interface Item { key: string; label: string; icon: ReactNode; run?: () => void; hint?: string; danger?: boolean }

export function ContextMenu() {
  const menu = useStore((s) => s.menu);
  const set = useStore((s) => s.set);
  const module = useStore((s) => s.module);
  const facetId = useStore((s) => s.facet);
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const items = useMenuItems();

  // close on navigation, outside press, wheel or resize
  useEffect(() => set({ menu: null }), [module, facetId, set]);
  useEffect(() => {
    if (!menu) return;
    const out = (e: Event) => { if (ref.current && !ref.current.contains(e.target as Node)) set({ menu: null }); };
    const close = () => set({ menu: null });
    window.addEventListener('pointerdown', out, true);
    window.addEventListener('wheel', close, { passive: true });
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('pointerdown', out, true);
      window.removeEventListener('wheel', close);
      window.removeEventListener('resize', close);
    };
  }, [menu, set]);
  // keep it inside the window, then focus the first item
  useLayoutEffect(() => {
    if (!menu || !ref.current) return setPos(null);
    const r = ref.current.getBoundingClientRect();
    setPos({ x: Math.max(8, Math.min(menu.x, window.innerWidth - r.width - 8)), y: Math.max(8, Math.min(menu.y, window.innerHeight - r.height - 8)) });
  }, [menu]);
  useEffect(() => {
    if (pos) ref.current?.querySelector<HTMLButtonElement>('[role=menuitem]:not([aria-disabled=true])')?.focus();
  }, [pos]);

  if (!menu || !items.length) return null;
  const onKey = (e: React.KeyboardEvent) => {
    const all = [...(ref.current?.querySelectorAll<HTMLButtonElement>('[role=menuitem]:not([aria-disabled=true])') ?? [])];
    const i = all.indexOf(document.activeElement as HTMLButtonElement);
    const to = (j: number) => { e.preventDefault(); all[(j + all.length) % all.length]?.focus(); };
    if (e.key === 'ArrowDown') to(i + 1);
    else if (e.key === 'ArrowUp') to(i - 1);
    else if (e.key === 'Home') to(0);
    else if (e.key === 'End') to(all.length - 1);
    else if (e.key === 'Tab') { e.preventDefault(); set({ menu: null }); }
  };
  return (
    <div
      ref={ref} role="menu" aria-label="Block actions" data-testid="context-menu" data-on={menu.on} onKeyDown={onKey}
      onContextMenu={(e) => e.preventDefault()}
      className="fixed z-[70] min-w-[220px] max-w-[300px] rounded-xl border border-line2 bg-s2 p-1 shadow-pop"
      style={{ left: pos?.x ?? menu.x, top: pos?.y ?? menu.y, visibility: pos ? 'visible' : 'hidden' }}
    >
      {items.map((it) => it.key.startsWith('—') ? <div key={it.key} className="my-1 h-px bg-line" /> : (
        <button
          key={it.key} role="menuitem" data-item={it.key} aria-disabled={!it.run || undefined}
          onClick={() => { if (!it.run) return; set({ menu: null }); it.run(); }}
          className={`flex w-full items-start gap-2.5 rounded-lg px-2.5 py-[7px] text-left text-sm outline-none ${it.run ? `${it.danger ? 'text-[#f0a098]' : 'text-fg/90'} hover:bg-white/[0.06] focus-visible:bg-white/[0.08]` : 'cursor-default text-dim'}`}
        >
          <span className="mt-[2px] shrink-0">{it.icon}</span>
          <span className="min-w-0">
            <span className="block">{it.label}</span>
            {it.hint && <span className="block text-2xs text-dim">{it.hint}</span>}
          </span>
        </button>
      ))}
    </div>
  );
}

function useMenuItems(): Item[] {
  const menu = useStore((s) => s.menu);
  const ix = useStore((s) => s.ix);
  const approvals = useStore((s) => s.approvals);
  const { mod, facet } = useCurrent();
  const draft = useDraft(mod?.id, facet);
  if (!menu || !ix || !mod) return [];
  const s = useStore.getState();
  const ro = !facet || facet.derived;
  const roHint = 'derived facet — read-only';
  const merged = facet ? mergeDraft(facet, draft) : { nodes: [], edges: [] };
  const copy = (id: string) => () => copyText(id).then((ok) => s.say(ok ? 'Id copied' : 'Copy not available here', ok ? 'ok' : 'warn'));
  const modApproved = (id: string) => {
    const m = ix.model.modules[id];
    return !m || m.approved || approvals[`${m.id}|module`] === m.hash;
  };
  const sep = (k: string): Item => ({ key: '—' + k, label: '', icon: null });

  if (menu.on === 'pane') {
    const out: Item[] = [
      { key: 'add', label: 'Add block here', icon: <Plus size={14} />, run: ro ? undefined : () => addBlockAt(menu.flow ?? { x: 0, y: 0 }), hint: ro ? roHint : 'a sketch, saved as a draft' },
      { key: 'ask', label: 'Request agent work…', icon: <Bot size={14} />, hint: 'a sentence becomes a work item here', run: () => s.set({ dialog: { kind: 'ask', module: mod.id, facet: facet?.id, label: facet ? `${mod.title} · ${facet.title}` : mod.title } }) },
      { key: 'feedback', label: 'Leave feedback on this module…', icon: <MessageSquarePlus size={14} />, run: () => s.set({ dialog: { kind: 'feedback', module: mod.id, label: mod.title } }) },
    ];
    if (!modApproved(mod.id)) out.push({ key: 'approve-module', label: 'Approve module', icon: <ShieldCheck size={14} />, run: () => s.approveModule(mod) });
    if (draft && facet) out.push(sep('d'), { key: 'discard', label: 'Discard draft', icon: <Trash2 size={14} />, danger: true, run: () => s.discardDraft(mod.id, facet.id) });
    return out;
  }

  if (menu.on === 'mark') {
    const mk = (draft?.marks ?? []).find((x) => x.id === menu.id);
    if (!mk || !facet) return [];
    return [
      ...(mk.type === 'note' ? [{ key: 'edit-note', label: 'Edit note', icon: <Pencil size={14} />, run: () => s.set({ dialog: { kind: 'note', module: mod.id, facet: facet.id, mark: mk.id } }) } as Item] : []),
      { key: 'delete-mark', label: 'Delete sketch', icon: <Trash2 size={14} />, danger: true, run: () => s.changeDraft(mod.id, facet, (d) => removeMark(d, mk.id), { marks: true }) },
    ];
  }

  if (menu.on === 'edge') {
    const e = merged.edges.find((x) => x.id === menu.id);
    if (!e || !facet) return [];
    return [
      e.draft === 'removed'
        ? { key: 'restore', label: 'Keep link', icon: <RotateCcw size={14} />, run: () => s.changeDraft(mod.id, facet, (d) => restoreEdge(d, e.id)) }
        : { key: 'delete', label: 'Delete link (draft)', icon: <Trash2 size={14} />, danger: true, run: ro ? undefined : () => s.changeDraft(mod.id, facet, (d) => removeEdge(facet, d, e.id)), hint: ro ? roHint : undefined },
      { key: 'copy', label: 'Copy id', icon: <Copy size={14} />, run: copy(e.id) },
    ];
  }

  const n: DNode | undefined = merged.nodes.find((x) => x.id === menu.id);
  if (!n || !facet) return [];
  const real = facet.nodes.find((x) => x.id === n.id);
  const dt = real ? drillTarget(ix, real, mod.id) : { view: null };
  const review = real ? effectiveReview(approvals, mod.id, facet, real) : 'n/a';
  const target = real?.module && real.module !== mod.id ? ix.model.modules[real.module] : undefined;
  const out: Item[] = [];
  if (dt.view) out.push({ key: 'open', label: target ? `Open ${target.title}` : 'Open', icon: <ArrowUpRight size={14} />, run: () => s.navigate(dt.view!) });
  out.push({
    key: 'ask', label: 'Request agent work…', icon: <Bot size={14} />,
    run: real ? () => s.set({ dialog: { kind: 'ask', module: mod.id, facet: facet.id, block: n.id, label: n.label } }) : undefined,
    hint: real ? 'a sentence becomes a work item here' : 'draft block — not in the repo yet',
  });
  out.push({
    key: 'feedback', label: 'Leave feedback…', icon: <MessageSquarePlus size={14} />,
    run: real ? () => s.set({ dialog: { kind: 'feedback', module: mod.id, facet: facet.id, block: n.id, label: n.label } }) : undefined,
    hint: real ? undefined : 'draft block — not in the repo yet',
  });
  const canApprove = real && (review === 'changed' || review === 'new');
  out.push({
    key: 'approve', label: 'Approve block', icon: <Check size={14} />,
    run: canApprove ? () => s.approve(mod.id, facet.id, real!) : undefined,
    hint: canApprove ? 'human only' : review === 'approved' ? 'already approved' : facet.derived ? 'derived — nothing to approve' : 'nothing to approve',
  });
  if (target && !modApproved(target.id)) out.push({ key: 'approve-module', label: 'Approve module', icon: <ShieldCheck size={14} />, run: () => s.approveModule(target), hint: target.title });
  out.push(sep('e'));
  out.push({
    key: 'edit', label: 'Edit text / Rename', icon: <Pencil size={14} />,
    run: ro || n.draft === 'removed' ? undefined : () => s.set({ dialog: { kind: 'edit', module: mod.id, facet: facet.id, node: n.id } }),
    hint: ro ? roHint : undefined,
  });
  out.push(n.draft === 'removed'
    ? { key: 'restore', label: 'Keep block', icon: <RotateCcw size={14} />, run: () => s.changeDraft(mod.id, facet, (d) => restoreNode(d, n.id)) }
    : {
      key: 'delete', label: 'Delete (draft)', icon: <Trash2 size={14} />, danger: true,
      run: ro ? undefined : () => { s.changeDraft(mod.id, facet, (d) => removeNode(facet, d, n.id)); if (!real) s.select(null); },
      hint: ro ? roHint : undefined,
    });
  out.push(sep('c'), { key: 'copy', label: 'Copy id', icon: <Copy size={14} />, run: copy(n.id) });
  return out;
}

// ------------------------------------------------------------------ dialogs
export function Dialogs() {
  const dialog = useStore((s) => s.dialog);
  const set = useStore((s) => s.set);
  if (!dialog) return null;
  const close = () => set({ dialog: null });
  return (
    <div className="fixed inset-0 z-[77] grid place-items-center bg-black/55 p-4" onPointerDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div role="dialog" aria-modal="true" className="w-[min(460px,100%)] rounded-2xl border border-line2 bg-s2 shadow-pop" data-testid={`dialog-${dialog.kind}`}>
        {dialog.kind === 'feedback' ? <FeedbackForm close={close} /> : dialog.kind === 'ask' ? <AskForm close={close} />
          : dialog.kind === 'passcode' ? <PasscodeForm close={close} />
          : dialog.kind === 'note' ? <NoteForm close={close} /> : <EditForm close={close} />}
      </div>
    </div>
  );
}

function Head({ title, sub, close }: { title: string; sub?: string; close: () => void }) {
  return (
    <div className="flex items-start gap-2 border-b border-line px-4 py-3">
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium text-fg">{title}</div>
        {sub && <div className="mt-0.5 truncate text-2xs text-dim">{sub}</div>}
      </div>
      <button aria-label="Close" onClick={close} className="grid h-7 w-7 place-items-center rounded-md text-mute hover:bg-white/[0.06]"><X size={14} /></button>
    </div>
  );
}

/** SPEC §4.10: the approver passcode, once per browser session; the first time it is created (typed twice). */
export const PASSCODE_MIN = 8;
function PasscodeForm({ close }: { close: () => void }) {
  const d = useStore((s) => s.dialog);
  const [pass, setPass] = useState('');
  const [again, setAgain] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  if (!d || d.kind !== 'passcode') return null;
  const setup = d.setup;
  const field = 'mt-1 h-11 w-full rounded-lg border border-line bg-white/[0.02] px-2.5 text-base text-fg outline-none focus:border-line2 sm:h-9 sm:text-sm';
  const send = async () => {
    if (busy) return;
    if (setup && pass.length < PASSCODE_MIN) return setErr(`At least ${PASSCODE_MIN} characters.`);
    if (setup && pass !== again) return setErr('The two passcodes differ.');
    if (!pass) return;
    setBusy(true); setErr('');
    try {
      await approverEnter(pass, setup ? again : undefined);
    } catch (e) {
      setBusy(false); setPass(''); setAgain('');
      return setErr(String((e as Error).message ?? e));
    }
    useStore.getState().set({ approver: true });
    close();
    await d.then();
  };
  return (
    <>
      <Head title={setup ? 'Create the approver passcode' : d.why ?? 'Approve needs passcode'} sub={setup ? 'Set once; the hub keeps only its hash, outside the repo' : 'Asked once per browser session'} close={close} />
      <form className="p-4" onSubmit={(e) => { e.preventDefault(); send(); }} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); close(); } }}>
        <label className="block text-2xs text-dim" htmlFor="passcode">{setup ? `New passcode (at least ${PASSCODE_MIN} characters)` : 'Passcode'}</label>
        <input id="passcode" type="password" autoFocus value={pass} onChange={(e) => setPass(e.target.value)} data-testid="passcode"
          autoComplete={setup ? 'new-password' : 'current-password'} className={field} />
        {setup && (
          <>
            <label className="mt-3 block text-2xs text-dim" htmlFor="passcode-again">Type it again</label>
            <input id="passcode-again" type="password" value={again} onChange={(e) => setAgain(e.target.value)} data-testid="passcode-again"
              autoComplete="new-password" className={field} />
          </>
        )}
        {err && <div role="alert" className="mt-2 text-2xs text-[#f87171]" data-testid="passcode-error">{err}</div>}
        <div className="mt-3 flex items-center justify-end gap-2">
          <Button type="button" onClick={close}>Cancel</Button>
          <Button primary type="submit" disabled={busy || !pass || (setup && !again)} data-testid="passcode-send">{busy ? 'Checking…' : setup ? 'Create passcode' : 'Continue'}</Button>
        </div>
      </form>
    </>
  );
}

function FeedbackForm({ close }: { close: () => void }) {
  const live = useLive();
  const d = useStore((s) => s.dialog);
  const leave = useStore((s) => s.leaveFeedback);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  if (!d || d.kind !== 'feedback') return null;
  const send = async () => {
    const t = text.trim();
    if (!t || busy) return;
    setBusy(true);
    try {
      await leave(d.module, d.facet, d.block, t);
      close();
    } catch {
      setBusy(false);
    }
  };
  return (
    <>
      <Head title={`Feedback on ${d.label}`} sub={`${d.module}${d.block ? ` · ${d.facet}#${d.block}` : ''}`} close={close} />
      <div className="p-4">
        <textarea
          autoFocus value={text} onChange={(e) => setText(e.target.value)} rows={4} data-testid="feedback-text"
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) send(); if (e.key === 'Escape') { e.preventDefault(); close(); } }}
          placeholder="What should change, or what is wrong?"
          className="w-full resize-y rounded-lg border border-line bg-white/[0.02] px-2.5 py-2 text-sm text-fg outline-none placeholder:text-dim focus:border-line2"
        />
        <div className="mt-2 text-2xs text-dim">
          {live ? `Saved to ${d.module}'s feedback.yaml. An agent finds it through the engine and resolves it.`
            : 'Static build: saved in this browser only, not in the repo.'}
        </div>
        <div className="mt-3 flex items-center justify-end gap-2">
          <Button onClick={close}>Cancel</Button>
          <Button primary disabled={!text.trim() || busy} onClick={send} data-testid="feedback-send">{busy ? 'Saving…' : 'Save feedback'}</Button>
        </div>
      </div>
    </>
  );
}

function EditForm({ close }: { close: () => void }) {
  const d = useStore((s) => s.dialog);
  const { mod, facet } = useCurrent();
  const draft = useDraft(mod?.id, facet);
  const n = d && d.kind === 'edit' && facet ? mergeDraft(facet, draft).nodes.find((x) => x.id === d.node) : undefined;
  const orig = n?.doc?.markdown ?? n?.detail ?? '';
  const [label, setLabel] = useState(n?.label ?? '');
  const [text, setText] = useState(n?.draftText ?? orig);
  if (!d || d.kind !== 'edit' || !n || !facet || !mod) return null;
  const save = () => {
    const patch: { label?: string; text?: string } = {};
    if (label.trim()) patch.label = label.trim();
    if (text !== orig || n.draft === 'added') patch.text = text;
    useStore.getState().changeDraft(mod.id, facet, (cur) => editNode(facet, cur, n.id, patch));
    close();
  };
  return (
    <>
      <Head title={n.draft === 'added' ? 'New block (draft)' : `Edit ${n.label}`} sub={`${mod.id} · ${facet.id}#${n.id}`} close={close} />
      <div className="p-4" onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) save(); if (e.key === 'Escape') { e.preventDefault(); close(); } }}>
        <label className="block text-2xs text-dim" htmlFor="edit-label">Label</label>
        <input
          id="edit-label" autoFocus value={label} onChange={(e) => setLabel(e.target.value)} data-testid="edit-label"
          onFocus={(e) => e.currentTarget.select()} onKeyDown={(e) => { if (e.key === 'Enter') save(); }}
          className="mt-1 h-9 w-full rounded-lg border border-line bg-white/[0.02] px-2.5 text-sm text-fg outline-none focus:border-line2"
        />
        <label className="mt-3 block text-2xs text-dim" htmlFor="edit-text">Text (markdown sketch)</label>
        <textarea
          id="edit-text" value={text} onChange={(e) => setText(e.target.value)} rows={5} data-testid="edit-text"
          className="mt-1 w-full resize-y rounded-lg border border-line bg-white/[0.02] px-2.5 py-2 font-mono text-xs leading-5 text-fg outline-none focus:border-line2"
        />
        <div className="mt-2 text-2xs text-dim">Saved as a draft beside the facet. An agent formalizes it into the facet and its markdown.</div>
        <div className="mt-3 flex items-center justify-end gap-2">
          <Button onClick={close}>Cancel</Button>
          <Button primary onClick={save} data-testid="edit-save">Save to draft</Button>
        </div>
      </div>
    </>
  );
}

/** Contextual work requests (WRK-12, SPEC §4.4): one sentence on a place; a new work item, or an ask on an open item for it. */
function AskForm({ close }: { close: () => void }) {
  const live = useLive();
  const d = useStore((s) => s.dialog);
  const ix = useStore((s) => s.ix);
  const say = useStore((s) => s.say);
  const [text, setText] = useState('');
  const [target, setTarget] = useState('');
  const [busy, setBusy] = useState(false);
  if (!d || d.kind !== 'ask' || !ix) return null;
  const open = ix.model.work.items.filter((i) => i.status !== 'done' && (i.touches ?? []).includes(d.module));
  const send = async () => {
    const t = text.trim();
    if (!t || busy) return;
    const ask = { module: d.module, facet: d.facet, block: d.block, text: t, item: target || undefined };
    setBusy(true);
    if (!live) {
      try {
        const st = safeStorage();
        const all = JSON.parse(st?.getItem('devkit.asks.v1') ?? '[]') as unknown[];
        st?.setItem('devkit.asks.v1', JSON.stringify([...all, { ...ask, at: new Date().toISOString() }]));
      } catch { /* blocked storage: the toast still says it was not sent */ }
      say('Static build: ask kept in this browser only — not sent to an agent', 'warn');
      return close();
    }
    try {
      const r = await postAsk(ask);
      say(r.created ? `Work item ${r.item} made — an agent picks it up` : `Added to ${r.item}`);
      close();
    } catch (e) {
      say(String((e as Error).message ?? e), 'err');
      setBusy(false);
    }
  };
  return (
    <>
      <Head title="Request agent work" sub={`${d.label} · ${d.module}${d.block ? ` · ${d.facet}#${d.block}` : d.facet ? ` · ${d.facet}` : ''}`} close={close} />
      <div className="p-4">
        <textarea
          autoFocus value={text} onChange={(e) => setText(e.target.value)} rows={3} data-testid="ask-text"
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) send(); if (e.key === 'Escape') { e.preventDefault(); close(); } }}
          placeholder="One sentence: “split this into read and parse”, “fill in the error cases”…"
          className="w-full resize-y rounded-lg border border-line bg-white/[0.02] px-2.5 py-2 text-sm text-fg outline-none placeholder:text-dim focus:border-line2"
        />
        <fieldset className="mt-2 space-y-1" data-testid="ask-target">
          <legend className="mb-1 text-2xs text-dim">Goes to</legend>
          <label className="flex items-center gap-2 text-sm text-fg/90"><input type="radio" name="ask-target" checked={!target} onChange={() => setTarget('')} /> a new work item for this place</label>
          {open.map((i) => (
            <label key={i.id} className="flex min-w-0 items-center gap-2 text-sm text-fg/90">
              <input type="radio" name="ask-target" value={i.id} checked={target === i.id} onChange={() => setTarget(i.id)} />
              <span className="font-mono text-xs text-mute">{i.id}</span><span className="min-w-0 truncate">{i.title}</span><span className="ml-auto shrink-0 text-2xs text-dim">{i.status}</span>
            </label>
          ))}
        </fieldset>
        <div className="mt-2 text-2xs text-dim">
          {live ? 'An agent fills in the content and tidies it; the result comes back as changed blocks for you to review.'
            : 'Static build: kept in this browser only, not sent.'}
        </div>
        <div className="mt-3 flex items-center justify-end gap-2">
          <Button onClick={close}>Cancel</Button>
          <Button primary disabled={!text.trim() || busy} onClick={send} data-testid="ask-send">{busy ? 'Sending…' : 'Ask'}</Button>
        </div>
      </div>
    </>
  );
}

/** DIA-12: the text of a sticky note (a sketch mark in the facet's draft). */
function NoteForm({ close }: { close: () => void }) {
  const d = useStore((s) => s.dialog);
  const { mod, facet } = useCurrent();
  const draft = useDraft(mod?.id, facet);
  const mk = d && d.kind === 'note' ? (draft?.marks ?? []).find((x) => x.id === d.mark) : undefined;
  const [text, setText] = useState(mk?.text ?? '');
  if (!d || d.kind !== 'note' || !mk || !mod || !facet) return null;
  const save = () => {
    useStore.getState().changeDraft(mod.id, facet, (cur) => upsertMark(cur, { ...mk, text: text.trim() }), { marks: true });
    close();
  };
  return (
    <>
      <Head title="Sticky note" sub={`${mod.id} · ${facet.id} · ${mk.id} (draft)`} close={close} />
      <div className="p-4" onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) save(); if (e.key === 'Escape') { e.preventDefault(); close(); } }}>
        <textarea autoFocus value={text} onChange={(e) => setText(e.target.value)} rows={4} data-testid="note-text"
          placeholder="What should change here?"
          className="w-full resize-y rounded-lg border border-line bg-white/[0.02] px-2.5 py-2 text-sm text-fg outline-none placeholder:text-dim focus:border-line2" />
        <div className="mt-2 text-2xs text-dim">Saved in the facet's draft; an agent tidies it into the facet and its markdown (DIA-12).</div>
        <div className="mt-3 flex items-center justify-end gap-2">
          <Button onClick={close}>Cancel</Button>
          <Button primary onClick={save} data-testid="note-save">Save note</Button>
        </div>
      </div>
    </>
  );
}
