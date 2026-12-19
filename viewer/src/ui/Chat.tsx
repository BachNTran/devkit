// Chat with the agents (WI-0018, SPEC §4.6, WAY-10/11): the owner talks to the director and the
// background agents from the hub, never a terminal. A thread shows the chat messages and, in the same
// place, that agent's work: its progress reports and open questions, and (for the director) the owner's
// point-and-tell asks. Live only: the thread files are read and written through the engine.
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bot, CircleHelp, FileText, MessageCircle, MousePointerClick, Send, User, X } from 'lucide-react';
import { useStore } from '../store';
import { fetchChatThread, postChatMessage, postChatRead, watchChat } from '../lib/source';
import { goItem } from '../lib/actions';
import { Presence } from './Agents';
import { relTime, useIsPhone } from '../lib/hooks';
import { IconButton, Md } from './bits';
import type { ChatMessage, ThreadEntry, WorkItem } from '../types';

export const DIRECTOR = 'director';

/** Subscribe once (App level). */
export function useChatFeed() {
  useEffect(() => watchChat((f) => useStore.getState().set({ chat: f })), []);
}

/** The primary-bar badge: messages from agents the owner has not read. */
export function ChatBadge() {
  const feed = useStore((s) => s.chat);
  const panel = useStore((s) => s.panel);
  const set = useStore((s) => s.set);
  if (!feed) return null;
  const unread = feed.threads.reduce((n, t) => n + t.unread.human, 0);
  const c = unread ? '#5eead4' : '#8da295';
  return (
    <button onClick={() => set({ panel: panel === 'chat' ? null : 'chat', menu: null })} data-testid="badge-chat" data-badge="chat"
      className={`fx-btn ${panel === 'chat' ? 'is-on' : ''}`}
      title={unread ? `${unread} unread from agents` : 'Chat with the agents'}>
      <MessageCircle size={13} style={{ color: c }} aria-hidden /><span className="text-dim max-2xl:hidden">chat</span>
      <span className="font-medium" style={{ color: c }}>{unread ? `${unread} new` : 'open'}</span>
    </button>
  );
}

/** One line of a thread: a chat message, or a work event of that agent shown in the same place. */
type Line =
  | { k: 'msg'; at: string; m: ChatMessage }
  | { k: 'work'; at: string; item: WorkItem; e: ThreadEntry };

const isAgent = (from: string, agent: string) => from === agent || from === `agent:${agent}` || from.endsWith(`:${agent}`);

/** The agent's work events: its reports and open questions; for the director also every ask and open question. */
function workLines(items: WorkItem[], agent: string): Line[] {
  const out: Line[] = [];
  for (const it of items) {
    for (const e of it.thread ?? []) {
      const mine = isAgent(e.from, agent);
      const keep = (mine && (e.kind === 'report' || (e.kind === 'question' && e.open)))
        || (agent === DIRECTOR && (e.kind === 'ask' || (e.kind === 'question' && e.open)));
      if (keep && e.at) out.push({ k: 'work', at: e.at, item: it, e });
    }
  }
  return out;
}

const drafts = new Map<string, string>();

export function ChatPanel() {
  const panel = useStore((s) => s.panel);
  const feed = useStore((s) => s.chat);
  const agents = useStore((s) => s.agents);
  const ix = useStore((s) => s.ix);
  const set = useStore((s) => s.set);
  const say = useStore((s) => s.say);
  const phone = useIsPhone();
  const agent = useStore((s) => s.chatAgent) || DIRECTOR;
  const setAgent = (a: string) => useStore.getState().set({ chatAgent: a });
  const [msgs, setMsgs] = useState<ChatMessage[]>([]);
  // the unsent text per thread outlives the panel, so going to an item and back keeps the answer being written
  const [text, setTextState] = useState(() => drafts.get(agent) ?? '');
  const setText = (t: string) => { drafts.set(agent, t); setTextState(t); };
  useEffect(() => setTextState(drafts.get(agent) ?? ''), [agent]);
  const [item, setItem] = useState('');
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const open = panel === 'chat';

  // every agent with a thread or a live status, the director first
  const names = useMemo(() => {
    const n = new Set<string>([DIRECTOR, ...(feed?.threads.map((t) => t.agent) ?? []), ...(agents?.agents.map((a) => a.id) ?? [])]);
    return [...n].sort((a, b) => (a === DIRECTOR ? -1 : b === DIRECTOR ? 1 : a.localeCompare(b)));
  }, [feed, agents]);
  const summary = feed?.threads.find((t) => t.agent === agent);
  const lastId = summary?.last?.id ?? 0;

  // load the thread when it opens or changes, and mark it read
  useEffect(() => {
    if (!open) return;
    let alive = true;
    fetchChatThread(agent).then((t) => { if (alive) setMsgs(t.messages); }).catch(() => alive && setMsgs([]));
    return () => { alive = false; };
  }, [open, agent, lastId]);
  useEffect(() => {
    if (!open || !summary?.unread.human) return;
    postChatRead(agent).then(() => {
      // the engine pushes a fresh feed too; clear the count now so the badge does not lag
      const f = useStore.getState().chat;
      if (f) useStore.getState().set({ chat: { ...f, threads: f.threads.map((t) => (t.agent === agent ? { ...t, unread: { ...t.unread, human: 0 } } : t)) } });
    }).catch(() => {});
  }, [open, agent, summary?.unread.human]);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [msgs.length, agent, open]);

  if (!open) return null;
  const items = ix?.model.work.items ?? [];
  const lines: Line[] = [...msgs.map((m): Line => ({ k: 'msg', at: m.at, m })), ...workLines(items, agent)]
    .sort((a, b) => a.at.localeCompare(b.at));
  const openItems = items.filter((i) => i.status !== 'done');
  const status = agents?.agents.find((a) => a.id === agent);

  const send = async () => {
    const t = text.trim();
    if (!t || busy) return;
    setBusy(true);
    try {
      const m = await postChatMessage(agent, t, item || undefined);
      setMsgs((cur) => (cur.some((x) => x.id === m.id) ? cur : [...cur, m]));
      setText(''); setItem('');
    } catch (e) {
      say(String((e as Error).message ?? e), 'err');
    } finally { setBusy(false); }
  };

  return createPortal(
    <div className={`fixed z-[60] flex overflow-hidden border border-line bg-s2 shadow-pop ${phone ? 'inset-x-0 bottom-0 top-12 flex-col' : 'bottom-3 right-3 top-14 w-[min(720px,calc(100vw-24px))] rounded-xl'}`}
      data-testid="chat-panel" role="dialog" aria-label="Chat with agents">
      <nav className={`${phone ? 'no-scrollbar flex shrink-0 gap-1 overflow-x-auto border-b border-line p-1.5' : 'w-[180px] shrink-0 overflow-y-auto border-r border-line p-1.5'}`} aria-label="Agents" data-testid="chat-threads">
        {!phone && <div className="px-2 pb-1 pt-1 text-2xs font-medium uppercase tracking-[0.08em] text-dim">Agents</div>}
        {names.map((n) => {
          const t = feed?.threads.find((x) => x.agent === n);
          const st = agents?.agents.find((a) => a.id === n);
          return (
            <button key={n} onClick={() => setAgent(n)} data-thread={n} aria-current={n === agent}
              className={`flex shrink-0 items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm ${phone ? '' : 'w-full'} ${n === agent ? 'bg-white/[0.08] text-fg' : 'text-mute hover:bg-white/[0.04] hover:text-fg'}`}>
              <span className="relative shrink-0" data-online={st?.online ? '1' : '0'}>
                <Bot size={13} style={{ color: st?.online ? '#5eead4' : '#8da295' }} />
                {st?.online && <span className="absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-full bg-[#5eead4]" aria-label="online" />}
              </span>
              <span className="min-w-0 truncate font-mono text-xs">{n}</span>
              {!!t?.unread.human && <span className="ml-auto shrink-0 rounded-full bg-[#5eead4] px-1.5 text-[10px] font-semibold text-[#06201a]" data-testid="chat-unread">{t.unread.human}</span>}
            </button>
          );
        })}
      </nav>
      <section className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="flex shrink-0 items-center gap-2 border-b border-line px-3 py-2.5">
          <span className="font-mono text-sm text-fg">{agent}</span>
          {/* WI-0053: is the agent there, and what is it doing right now */}
          <Presence a={status} testid="chat-presence" />
          <IconButton label="Close" className="ml-auto -mr-1" onClick={() => set({ panel: null })}><X size={14} /></IconButton>
        </div>
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3" data-testid="chat-lines">
          {lines.length === 0 && <div className="py-8 text-center text-sm text-mute">No messages yet. Write to {agent} below.</div>}
          {lines.map((l) => l.k === 'msg' ? (
            <div key={`m${l.m.id}`} className={`flex ${l.m.from === 'human' ? 'justify-end' : ''}`} data-testid="chat-msg" data-from={l.m.from}>
              <div className={`max-w-[85%] rounded-2xl border px-3 py-2 ${l.m.from === 'human' ? 'rounded-br-md border-white/10 bg-white/[0.07]' : 'rounded-bl-md border-line bg-white/[0.02]'}`}>
                <div className="mb-0.5 flex items-center gap-1.5 text-2xs text-dim">
                  {l.m.from === 'human' ? <User size={10} /> : <Bot size={10} />}
                  <span>{l.m.from === 'human' ? 'you' : agent}</span>
                  {l.m.item && <button className="font-mono text-[#5eead4] hover:underline" onClick={() => { set({ panel: null }); goItem(l.m.item!); }}>{l.m.item}</button>}
                  <span className="ml-auto pl-2">{relTime(l.m.at)}</span>
                </div>
                <Md src={l.m.text} className="text-sm" />
              </div>
            </div>
          ) : (
            <button key={`w${l.item.id}${l.at}`} onClick={() => { set({ panel: null }); goItem(l.item.id); }} data-testid="chat-work" data-kind={l.e.kind}
              className="block w-full rounded-lg border border-dashed border-line2 px-3 py-2 text-left hover:bg-white/[0.03]">
              <span className="flex items-center gap-1.5 text-2xs text-dim">
                {l.e.kind === 'report' ? <FileText size={11} /> : l.e.kind === 'ask' ? <MousePointerClick size={11} /> : <CircleHelp size={11} className="text-[#f2b450]" />}
                <span className={l.e.kind === 'question' ? 'text-[#f2b450]' : ''}>{l.e.kind}</span> · {l.e.from} · <span className="font-mono">{l.item.id}</span>
                <span className="ml-auto">{relTime(l.at)}</span>
              </span>
              <span className="mt-0.5 block text-sm text-fg/85">{l.e.text}</span>
              {!!l.e.files?.length && <span className="mt-0.5 block truncate font-mono text-[10.5px] text-dim">{l.e.files.join(' · ')}</span>}
            </button>
          ))}
          <div ref={end} />
        </div>
        <div className="shrink-0 border-t border-line p-2">
          <div className="flex items-end gap-2 rounded-xl border border-line2 bg-white/[0.02] p-1.5 focus-within:border-white/25">
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} data-testid="chat-input"
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
              placeholder={`Message ${agent}… (Enter sends, Shift+Enter: new line)`}
              className="min-h-[40px] flex-1 resize-none bg-transparent px-2 py-1.5 text-sm text-fg outline-none placeholder:text-dim" />
            <button aria-label="Send" disabled={busy || !text.trim()} onClick={send} data-testid="chat-send"
              className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-fg text-bg disabled:opacity-30"><Send size={15} /></button>
          </div>
          <label className="mt-1.5 flex items-center gap-2 px-1 text-2xs text-dim">
            about
            <select value={item} onChange={(e) => setItem(e.target.value)} data-testid="chat-item"
              className="h-7 min-w-0 max-w-[60%] rounded-md border border-line bg-s1 px-1.5 text-xs text-fg/90">
              <option value="">no work item</option>
              {openItems.map((i) => <option key={i.id} value={i.id}>{i.id} · {i.title}</option>)}
            </select>
          </label>
        </div>
      </section>
    </div>,
    document.body,
  );
}
