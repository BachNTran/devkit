// The attention queue (WI-0045, WRK-15, SPEC §4.7): everything waiting on the owner, ranked by the engine
// (impact × urgency) and grouped by topic. Phone first (the owner mostly uses the phone): one card at a time with
// the question, a line of context and big answer buttons, Skip and Details. Desktop: the ranked list, with the
// same cards one click away. A count badge in the top bar opens it (key `i`). Live only: GET /api/attention,
// refreshed when the model or a chat changes.
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { BellRing, ChevronRight, Layers, List, Send, SkipForward, X } from 'lucide-react';
import { useStore } from '../store';
import { postChatMessage, postThreadReply, watchAttention } from '../lib/source';
import { goItem, goModule } from '../lib/actions';
import { relTime, useIsPhone } from '../lib/hooks';
import { IconButton } from './bits';
import { MadeItems } from './Chat';
import type { AttentionEntry, AttentionKind, ThreadEntry } from '../types';

/** Colour always comes with the kind's name. */
export const KIND: Record<AttentionKind, { c: string; label: string }> = {
  blocked: { c: '#e0736b', label: 'blocked' },
  question: { c: '#f2b450', label: 'question' },
  decision: { c: '#f2b450', label: 'decision' },
  review: { c: '#a3e635', label: 'review' },
  approval: { c: '#5eead4', label: 'approval' },
  chat: { c: '#5eead4', label: 'chat' },
  unfiled: { c: '#f2b450', label: 'unfiled' },
  inbox: { c: '#8da295', label: 'inbox note' },
  feedback: { c: '#8da295', label: 'feedback' },
};

/** Subscribe once (App level). */
export function useAttentionFeed() {
  useEffect(() => watchAttention((f) => useStore.getState().set({ attention: f })), []);
}

/** Open what an entry is about: its item, module, chat thread; an inbox note without an item goes to the director. */
export function openSource(e: AttentionEntry) {
  const s = useStore.getState();
  const src = e.source;
  const item = src.item ?? (src.type === 'item' ? src.id : undefined);
  if (src.type === 'chat' || (src.type === 'inbox' && !item)) return s.set({ panel: 'chat', chatAgent: src.agent ?? 'director', menu: null });
  s.set({ panel: null });
  if (item) return goItem(item);
  if (src.module) return goModule(src.module);
  if (src.type === 'module') return goModule(src.id);
}

/** Top-bar badge: how many things wait on the owner; amber when any, with the count in words. */
export function AttentionBadge({ compact = false }: { compact?: boolean }) {
  const feed = useStore((s) => s.attention);
  const panel = useStore((s) => s.panel);
  const set = useStore((s) => s.set);
  if (!feed) return null;
  const n = feed.total;
  const c = n ? '#f2b450' : '#8da295';
  if (compact)
    return (
      <button onClick={() => set({ panel: panel === 'attention' ? null : 'attention', menu: null, drawer: false })} data-testid="badge-attention" data-badge="attention"
        aria-label={`${n} things need you`} className="flex h-10 min-w-[40px] items-center justify-center gap-1 rounded-lg px-2 text-xs">
        <BellRing size={16} style={{ color: c }} aria-hidden /><span className="font-medium" style={{ color: c }} data-testid="attention-count">{n}</span>
      </button>
    );
  return (
    <button onClick={() => set({ panel: panel === 'attention' ? null : 'attention', menu: null })} data-testid="badge-attention" data-badge="attention"
      className={`fx-btn ${panel === 'attention' ? 'is-on' : ''}`} title={n ? `${n} things wait on you (i)` : 'Nothing waits on you (i)'}>
      <BellRing size={13} style={{ color: c }} aria-hidden /><span className="text-dim max-2xl:hidden">needs you</span>
      <span className="font-medium" style={{ color: c }} data-testid="attention-count">{n}</span>
    </button>
  );
}

function Row({ e }: { e: AttentionEntry }) {
  const k = KIND[e.kind] ?? { c: '#8da295', label: e.kind };
  return (
    <li>
      <button onClick={() => openSource(e)} className="fx-click min-h-[44px] px-3 py-2" data-testid="attention-row" data-kind={e.kind}
        title={`rank ${e.rank} = impact ${e.impact} × urgency ${e.urgency}`}>
        <span className="w-[68px] shrink-0 text-2xs font-medium" style={{ color: k.c }}>{k.label}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm text-fg/90">{e.title}</span>
          <span className="block truncate text-2xs text-dim">
            <span className="font-mono">{e.source.item ?? e.source.module ?? e.source.agent ?? e.source.id}</span>
            {e.at ? ` · ${relTime(e.at)}` : ''}
          </span>
        </span>
        <span className="shrink-0 font-mono text-2xs text-mute" aria-label={`rank ${e.rank}`}>{e.rank.toFixed(1)}</span>
        <ChevronRight size={14} className="fx-chev" aria-hidden />
      </button>
      {(e.kind === 'inbox' || e.kind === 'feedback') && <div className="px-3 pb-1"><MadeItems source={`${e.kind}:${e.source.id}`} onGo={() => useStore.getState().set({ panel: null })} /></div>}
    </li>
  );
}

type Opt = { label: string; recommended?: boolean };
/** The thread entry an entry points at (a question or decision of a work item). */
function threadEntry(e: AttentionEntry): ThreadEntry | undefined {
  const item = e.source.item ?? (e.source.type === 'item' ? e.source.id : undefined);
  return item !== undefined && e.source.entry !== undefined ? useStore.getState().ix?.workItem(item)?.thread?.[e.source.entry] : undefined;
}
/** Answer options: the entry's own `options` (with `recommended` = index or label) first; a decision can be confirmed. */
function optionsOf(e: AttentionEntry): Opt[] {
  const t = threadEntry(e) as (ThreadEntry & { options?: unknown; recommended?: unknown }) | undefined;
  const raw = Array.isArray(t?.options) ? (t!.options as unknown[]).map(String) : e.kind === 'decision' ? ['Confirm'] : [];
  const rec = t?.recommended;
  const out = raw.map((label, i) => ({ label, recommended: rec === i || rec === label || (e.kind === 'decision' && i === 0) }));
  return [...out.filter((o) => o.recommended), ...out.filter((o) => !o.recommended)];
}
const keyOf = (e: AttentionEntry) => `${e.kind}|${e.source.type}|${e.source.id}|${e.source.entry ?? ''}`;

/** Post the owner's answer. A question is answered on its item's thread; a decision has no answer API, so it
 *  goes to the director chat as `<item> decision #<n>: <answer>`. */
async function answer(e: AttentionEntry, text: string) {
  const item = e.source.item ?? e.source.id;
  if (e.kind === 'question') return postThreadReply(item, text, e.source.entry);
  await postChatMessage('director', `${item} decision #${e.source.entry ?? '?'}: ${text}`, item);
}

/** One thing at a time: what it is, a line of context, big answer buttons, Skip and Details. */
function Card({ e, pos, count, onDone, onSkip }: { e: AttentionEntry; pos: number; count: number; onDone: () => void; onSkip: () => void }) {
  const say = useStore((s) => s.say);
  const ix = useStore((s) => s.ix);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => setText(''), [keyOf(e)]);
  const k = KIND[e.kind] ?? { c: '#8da295', label: e.kind };
  const item = e.source.item ?? (e.source.type === 'item' ? e.source.id : undefined);
  const w = item ? ix?.workItem(item) : undefined;
  const canAnswer = (e.kind === 'question' || e.kind === 'decision') && !!item;
  const opts = canAnswer ? optionsOf(e) : [];
  const send = async (t: string) => {
    if (!t.trim() || busy) return;
    setBusy(true);
    try { await answer(e, t.trim()); say(e.kind === 'question' ? `Answered on ${item}` : `Sent to the director · ${item}`); onDone(); }
    catch (err) { say(String((err as Error).message ?? err), 'err'); }
    finally { setBusy(false); }
  };
  const open = { approval: 'Open to approve', review: 'Open to review', chat: 'Open the chat', blocked: 'Open the item' } as Record<string, string>;
  return (
    <article className="flex min-h-0 flex-1 flex-col gap-4 p-4" data-testid="attention-card" data-kind={e.kind}>
      <div className="flex items-center gap-2 text-xs">
        <span className="font-semibold" style={{ color: k.c }}>{k.label}</span>
        <span className="text-dim">· {e.topic}</span>
        <span className="ml-auto text-dim" data-testid="attention-pos">{pos} of {count}</span>
      </div>
      <p className="text-[17px] leading-[25px] text-fg [overflow-wrap:anywhere]" data-testid="attention-question">{e.title}</p>
      <p className="truncate text-xs text-mute" data-testid="attention-context">
        <span className="font-mono">{item ?? e.source.module ?? e.source.agent ?? e.source.id}</span>{w ? ` · ${w.title}` : ''}{e.at ? ` · ${relTime(e.at)}` : ''}
      </p>
      <div className="mt-auto grid gap-2">
        {opts.map((o) => (
          <button key={o.label} disabled={busy} onClick={() => send(o.label)} data-testid="attention-option" data-recommended={o.recommended ? '1' : '0'}
            className={`fx-click min-h-[52px] !justify-center px-4 text-[15px] font-medium ${o.recommended ? '!border-[#5eead4]/50 !bg-[#5eead4]/10 text-[#5eead4]' : 'text-fg'}`}>
            {o.label}{o.recommended && <span className="text-2xs font-normal text-[#5eead4]/80">recommended</span>}
          </button>
        ))}
        {canAnswer && (
          <div className="flex items-end gap-2 rounded-xl border border-line2 bg-s1 p-1.5 focus-within:border-[#5eead4]/40">
            <textarea value={text} onChange={(x) => setText(x.target.value)} rows={2} data-testid="attention-answer" aria-label="Answer in words"
              onKeyDown={(x) => { if (x.key === 'Enter' && !x.shiftKey) { x.preventDefault(); send(text); } }}
              placeholder={opts.length ? 'Or answer in words…' : 'Your answer…'} className="min-h-[44px] flex-1 resize-none bg-transparent px-2 py-1.5 text-[15px] text-fg outline-none placeholder:text-dim" />
            <button aria-label="Send answer" disabled={busy || !text.trim()} onClick={() => send(text)} data-testid="attention-send"
              className="grid h-11 w-11 shrink-0 place-items-center rounded-lg bg-[#5eead4] text-[#06201a] disabled:opacity-30"><Send size={16} /></button>
          </div>
        )}
        {!canAnswer && (
          <button onClick={() => openSource(e)} data-testid="attention-open" className="fx-click min-h-[52px] !justify-center px-4 text-[15px] font-medium text-[#5eead4]">
            {open[e.kind] ?? 'Open it'} <ChevronRight size={16} />
          </button>
        )}
        <div className="grid grid-cols-2 gap-2">
          <button onClick={onSkip} data-testid="attention-skip" className="fx-click min-h-[48px] !justify-center text-sm text-mute"><SkipForward size={15} /> Skip</button>
          <button onClick={() => openSource(e)} data-testid="attention-details" className="fx-click min-h-[48px] !justify-center text-sm text-mute">Details <ChevronRight size={15} /></button>
        </div>
      </div>
    </article>
  );
}

export function AttentionPanel() {
  const feed = useStore((s) => s.attention);
  const panel = useStore((s) => s.panel);
  const set = useStore((s) => s.set);
  const phone = useIsPhone();
  const [cards, setCards] = useState<boolean | null>(null); // null: phone cards, desktop list
  const [skipped, setSkipped] = useState<string[]>([]);
  const [answered, setAnswered] = useState<string[]>([]);
  if (panel !== 'attention' || !feed) return null;
  const oneByOne = cards ?? phone;
  // ranked across topics for the cards; skipped ones go to the back, answered ones leave until the feed drops them
  const ranked = feed.groups.flatMap((g) => g.entries).filter((e) => !answered.includes(keyOf(e))).sort((a, b) => b.rank - a.rank);
  const queue = [...ranked.filter((e) => !skipped.includes(keyOf(e))), ...ranked.filter((e) => skipped.includes(keyOf(e)))];
  const cur = queue[0];
  return createPortal(
    <div className={`fixed z-[60] flex flex-col overflow-hidden border border-line bg-s2 shadow-pop ${phone ? 'inset-0' : 'bottom-3 right-3 top-14 w-[min(460px,calc(100vw-24px))] rounded-xl'}`}
      data-testid="attention-panel" data-mode={oneByOne ? 'cards' : 'list'} role="dialog" aria-label="Needs you">
      <div className="flex items-center gap-2 border-b border-line px-3 py-2.5">
        <BellRing size={14} className="text-[#f2b450]" aria-hidden />
        <span className="text-sm font-medium">Needs you</span>
        <span className="text-xs text-dim">{queue.length} waiting</span>
        <button onClick={() => setCards(!oneByOne)} data-testid="attention-mode" className="fx-btn ml-auto" title={oneByOne ? 'Show the ranked list' : 'Answer one at a time'}>
          {oneByOne ? <><List size={13} aria-hidden /> list</> : <><Layers size={13} aria-hidden /> one by one</>}
        </button>
        <IconButton label="Close" className="-mr-1" onClick={() => set({ panel: null })}><X size={phone ? 17 : 14} /></IconButton>
      </div>
      {oneByOne ? (
        cur ? <Card e={cur} pos={1 + answered.length} count={queue.length + answered.length}
                onDone={() => setAnswered([...answered, keyOf(cur)])}
                onSkip={() => setSkipped([...skipped.filter((k) => k !== keyOf(cur)), keyOf(cur)])} />
          : <div className="grid flex-1 place-items-center px-6 text-center text-sm text-mute" data-testid="attention-empty">Nothing waits on you.</div>
      ) : (
        <>
          <div className="min-h-0 flex-1 overflow-auto p-2">
            {feed.total === 0 && <div className="px-3 py-8 text-center text-sm text-mute" data-testid="attention-empty">Nothing waits on you.</div>}
            {feed.groups.map((g) => (
              <section key={g.topic} className="mb-3" data-testid="attention-group" data-topic={g.topic}>
                <div className="mb-1 flex items-center gap-2 px-1 text-2xs font-medium uppercase tracking-[0.08em] text-dim">
                  {g.topic}<span className="font-normal normal-case tracking-normal">· {g.count}</span>
                </div>
                <ul className="grid gap-1.5">{g.entries.map((e, i) => <Row key={`${keyOf(e)}${i}`} e={e} />)}</ul>
              </section>
            ))}
          </div>
          <div className="shrink-0 border-t border-line px-3 py-2 text-2xs text-dim" title={feed.formula}>rank = impact × urgency · most urgent first</div>
        </>
      )}
    </div>,
    document.body,
  );
}
