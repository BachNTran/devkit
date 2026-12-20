// Chat with the agents (WI-0018, SPEC §4.6, WAY-10/11): the owner talks to the director and the
// background agents from the hub, never a terminal. A thread shows the chat messages and, in the same
// place, that agent's work: its progress reports and open questions, and (for the director) the owner's
// point-and-tell asks. Live only: the thread files are read and written through the engine.
// WI-0048: files and images go in by paste, drop or the paperclip, are previewed before sending, and show in
// the thread (images inline, other files as download chips); owner and agent bubbles, timestamps, item chips.
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bot, ChevronRight, CircleHelp, Download, FileText, MessageCircle, MousePointerClick, Paperclip, Send, User, X } from 'lucide-react';
import { useStore } from '../store';
import { chatFileUrl, fetchChatThread, postChatMessage, postChatRead, watchChat, type ChatUpload } from '../lib/source';
import { goItem } from '../lib/actions';
import { Presence } from './Agents';
import { ChatUsage } from './Analysis';
import { relTime, useIsPhone } from '../lib/hooks';
import { statusColor, statusLabel } from '../lib/theme';
import { IconButton, Md } from './bits';
import type { ChatAttachment, ChatMessage, ThreadEntry, WorkItem } from '../types';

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
/** Files picked for the next message, per thread (they outlive the panel like the text). SPEC §4.6 limits. */
const pending = new Map<string, ChatUpload[]>();
export const MAX_FILES = 4;
export const MAX_BYTES = 5_000_000;

/** "11:05" today, "19 Dec 11:05" before; the full date and time on hover. */
export function clock(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(+d)) return '';
  const t = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? t : `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} ${t}`;
}
export const fileSize = (b: number) => (b < 1024 ? `${b} B` : b < 1_048_576 ? `${Math.round(b / 1024)} KB` : `${(b / 1_048_576).toFixed(1)} MB`);
const dataBytes = (data: string) => Math.floor(((data.length - data.indexOf(',') - 1) * 3) / 4);

/** A linked work item: raised, opens the item (DIA-16); status in colour and words. */
export function ItemChip({ id, onGo }: { id: string; onGo?: () => void }) {
  const it = useStore((s) => s.ix?.workItem(id));
  const c = statusColor(it?.status);
  return (
    <button type="button" onClick={() => { onGo?.(); goItem(id); }} data-testid="chat-item-chip" data-item={id}
      title={it ? `${id} · ${it.title} · ${statusLabel(it.status)}` : id}
      className="fx-click !inline-flex !w-auto max-w-full !gap-1.5 !rounded-md px-1.5 py-0.5 text-2xs">
      <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: c }} aria-hidden />
      <span className="font-mono text-fg/90">{id}</span>
      {it && <span className="min-w-0 truncate text-mute">{it.title}</span>}
      {it && <span className="shrink-0" style={{ color: c }}>{statusLabel(it.status)}</span>}
      <ChevronRight size={11} className="fx-chev" aria-hidden />
    </button>
  );
}

/** WRK-20: the items made from a source (`chat:<agent>#<n>`, `inbox:<id>`, `feedback:<id>`), as live status chips. */
export function MadeItems({ source, onGo }: { source: string; onGo?: () => void }) {
  const made = useStore((s) => s.ix?.model.work.sources?.[source]);
  if (!made?.length) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-1" data-testid="made-items" data-source={source} aria-label="Work items made from this">
      {made.map((m) => <ItemChip key={m.id} id={m.id} onGo={onGo} />)}
    </div>
  );
}

/** An image that loads after the scroll to the end would push the end out of view: follow it when near the end. */
function stickToEnd(e: React.SyntheticEvent<HTMLImageElement>) {
  const box = e.currentTarget.closest('[data-testid="chat-lines"]');
  if (box && box.scrollHeight - box.scrollTop - box.clientHeight < e.currentTarget.height + 120) box.scrollTop = box.scrollHeight;
}

/** A sent file: an image inline (opens full size), anything else a download chip. */
function Attachment({ agent, a }: { agent: string; a: ChatAttachment }) {
  const url = chatFileUrl(agent, a.file);
  if (a.image)
    return (
      <a href={url} target="_blank" rel="noopener noreferrer" title={`${a.name} · ${fileSize(a.bytes)} — open full size`} data-testid="chat-image" className="block">
        <img src={url} alt={a.name} loading="lazy" onLoad={stickToEnd} className="max-h-60 max-w-full rounded-lg border border-line2 bg-black/20 object-contain" />
      </a>
    );
  return (
    <a href={url} download={a.name} data-testid="chat-file" title={`Download ${a.name}`}
      className="fx-click !inline-flex !w-auto max-w-full !gap-2 !rounded-lg px-2.5 py-1.5 text-xs">
      <FileText size={14} className="shrink-0 text-[#5eead4]" aria-hidden />
      <span className="min-w-0 truncate text-fg/90">{a.name}</span>
      <span className="shrink-0 text-2xs text-dim">{fileSize(a.bytes)}</span>
      <Download size={12} className="shrink-0 text-mute" aria-hidden />
    </a>
  );
}

/** One chat message: the owner on the right (mint), the agent on the left (neutral, with its avatar). */
function Bubble({ m, agent, onGo }: { m: ChatMessage; agent: string; onGo: () => void }) {
  const mine = m.from === 'human';
  const files = m.attachments ?? [];
  return (
    <div className={`flex gap-2 ${mine ? 'flex-row-reverse' : ''}`} data-testid="chat-msg" data-from={m.from}>
      <span className={`mt-5 grid h-6 w-6 shrink-0 place-items-center rounded-full border ${mine ? 'border-[#5eead4]/30 bg-[#5eead4]/10 text-[#5eead4]' : 'border-line2 bg-s3 text-mute'}`} aria-hidden>
        {mine ? <User size={12} /> : <Bot size={12} />}
      </span>
      <div className={`flex min-w-0 max-w-[80%] flex-col ${mine ? 'items-end' : 'items-start'}`}>
        <div className="mb-1 flex items-baseline gap-1.5 px-1 text-2xs">
          <span className="font-medium text-fg/80">{mine ? 'You' : agent}</span>
          <time dateTime={m.at} title={new Date(m.at).toLocaleString('en-GB')} className="text-dim" data-testid="chat-time">{clock(m.at)}</time>
        </div>
        <div className={`min-w-0 max-w-full rounded-2xl border px-3 py-2 ${mine ? 'rounded-tr-md border-[#5eead4]/25 bg-[#5eead4]/[0.09]' : 'rounded-tl-md border-line2 bg-s3'}`}>
          {m.text && <Md src={m.text} className="text-sm [overflow-wrap:anywhere]" />}
          {!!files.length && (
            <div className={`flex flex-col gap-1.5 ${m.text ? 'mt-2' : ''} ${mine ? 'items-end' : 'items-start'}`} data-testid="chat-attachments">
              {files.map((a) => <Attachment key={a.file} agent={agent} a={a} />)}
            </div>
          )}
          {m.item && <div className="mt-2 flex"><ItemChip id={m.item} onGo={onGo} /></div>}
          <MadeItems source={`chat:${agent}#${m.id}`} onGo={onGo} />
        </div>
      </div>
    </div>
  );
}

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
  const [files, setFilesState] = useState<ChatUpload[]>(() => pending.get(agent) ?? []);
  const setFiles = (f: ChatUpload[]) => { pending.set(agent, f); setFilesState(f); };
  useEffect(() => setFilesState(pending.get(agent) ?? []), [agent]);
  const [dragging, setDragging] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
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

  // read picked, pasted or dropped files into data: URLs; the engine re-checks every limit
  const addFiles = (list: File[]) => {
    let room = MAX_FILES - (pending.get(agent)?.length ?? 0);
    for (const f of list) {
      if (room <= 0) { say(`At most ${MAX_FILES} files per message`, 'warn'); break; }
      if (f.size > MAX_BYTES) { say(`${f.name || 'file'} is over 5 MB`, 'warn'); continue; }
      room--;
      const r = new FileReader();
      const name = f.name || `pasted.${(f.type.split('/')[1] || 'bin').replace(/[^a-z0-9]/g, '')}`;
      r.onload = () => {
        const cur = pending.get(agent) ?? [];
        if (cur.length < MAX_FILES) setFiles([...cur, { name, type: f.type || 'application/octet-stream', data: String(r.result) }]);
      };
      r.readAsDataURL(f);
    }
  };

  const send = async () => {
    const t = text.trim();
    if ((!t && !files.length) || busy) return;
    setBusy(true);
    try {
      const m = await postChatMessage(agent, t, item || undefined, files);
      setMsgs((cur) => (cur.some((x) => x.id === m.id) ? cur : [...cur, m]));
      setText(''); setItem(''); setFiles([]);
    } catch (e) {
      say(String((e as Error).message ?? e), 'err');
    } finally { setBusy(false); }
  };
  const close = () => set({ panel: null });

  return createPortal(
    <div className={`fixed z-[60] flex overflow-hidden border border-line bg-s2 shadow-pop ${phone ? 'inset-x-0 bottom-0 top-12 flex-col' : 'bottom-3 right-3 top-14 w-[min(720px,calc(100vw-24px))] rounded-xl'}`}
      data-testid="chat-panel" role="dialog" aria-label="Chat with agents"
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDragging(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false); }}
      onDrop={(e) => { if (!e.dataTransfer.files.length) return; e.preventDefault(); setDragging(false); addFiles([...e.dataTransfer.files]); }}>
      {dragging && (
        <div className="pointer-events-none absolute inset-2 z-10 grid place-items-center rounded-xl border-2 border-dashed border-[#5eead4]/60 bg-[#0b0f0d]/80 text-sm text-[#5eead4]" data-testid="chat-drop">
          <span className="flex items-center gap-2"><Paperclip size={16} /> Drop files to attach (up to {MAX_FILES}, 5 MB each)</span>
        </div>
      )}
      <nav className={`${phone ? 'no-scrollbar flex shrink-0 gap-1 overflow-x-auto border-b border-line p-1.5' : 'flex w-[180px] shrink-0 flex-col overflow-y-auto border-r border-line p-1.5'}`} aria-label="Agents" data-testid="chat-threads">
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
        {!phone && <div className="mt-auto pt-2"><ChatUsage /></div>}
      </nav>
      <section className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="flex shrink-0 items-center gap-2 border-b border-line px-3 py-2.5">
          <span className="font-mono text-sm text-fg">{agent}</span>
          {/* WI-0053: is the agent there, and what is it doing right now */}
          <Presence a={status} testid="chat-presence" />
          <IconButton label="Close" className="ml-auto -mr-1" onClick={close}><X size={14} /></IconButton>
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-4" data-testid="chat-lines">
          {lines.length === 0 && <div className="py-8 text-center text-sm text-mute">No messages yet. Write to {agent} below.</div>}
          {lines.map((l) => l.k === 'msg' ? (
            <Bubble key={`m${l.m.id}`} m={l.m} agent={agent} onGo={close} />
          ) : (
            <button key={`w${l.item.id}${l.at}`} onClick={() => { close(); goItem(l.item.id); }} data-testid="chat-work" data-kind={l.e.kind}
              className="mx-auto block w-full max-w-[92%] rounded-lg border border-dashed border-line2 px-3 py-2 text-left hover:border-white/25 hover:bg-white/[0.03]">
              <span className="flex items-center gap-1.5 text-2xs text-dim">
                {l.e.kind === 'report' ? <FileText size={11} /> : l.e.kind === 'ask' ? <MousePointerClick size={11} /> : <CircleHelp size={11} className="text-[#f2b450]" />}
                <span className={l.e.kind === 'question' ? 'text-[#f2b450]' : ''}>{l.e.kind}</span> · {l.e.from} · <span className="font-mono">{l.item.id}</span>
                <time dateTime={l.at} title={relTime(l.at)} className="ml-auto">{clock(l.at)}</time>
              </span>
              <span className="mt-0.5 block text-sm text-fg/85">{l.e.text}</span>
              {!!l.e.files?.length && <span className="mt-0.5 block truncate font-mono text-[10.5px] text-dim">{l.e.files.join(' · ')}</span>}
            </button>
          ))}
          <div ref={end} />
        </div>
        <div className="shrink-0 border-t border-line p-2.5" data-testid="chat-composer">
          <div className="rounded-xl border border-line2 bg-s1 focus-within:border-[#5eead4]/40">
            {!!files.length && (
              <ul className="flex flex-wrap gap-2 border-b border-line p-2" data-testid="chat-pending" aria-label="Files to send">
                {files.map((f, i) => (
                  <li key={i} className="relative" data-testid="chat-pending-file" data-image={f.type.startsWith('image/') ? '1' : '0'}>
                    {f.type.startsWith('image/')
                      ? <img src={f.data} alt={f.name} className="h-16 w-20 rounded-lg border border-line2 object-cover" />
                      : <span className="flex h-16 w-36 flex-col justify-center gap-0.5 rounded-lg border border-line2 bg-s3 px-2 text-2xs">
                          <FileText size={14} className="text-[#5eead4]" aria-hidden />
                          <span className="truncate text-fg/90">{f.name}</span>
                          <span className="text-dim">{fileSize(dataBytes(f.data))}</span>
                        </span>}
                    <button type="button" aria-label={`Remove ${f.name}`} title={`Remove ${f.name}`} data-testid="chat-pending-remove"
                      onClick={() => setFiles(files.filter((_, j) => j !== i))}
                      className="absolute -right-1.5 -top-1.5 grid h-5 w-5 place-items-center rounded-full border border-line2 bg-s2 text-mute hover:text-fg"><X size={11} /></button>
                  </li>
                ))}
              </ul>
            )}
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} data-testid="chat-input" aria-label={`Message ${agent}`}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
              onPaste={(e) => {
                const pasted = [...e.clipboardData.files];
                if (!pasted.length) return;
                if (!e.clipboardData.getData('text/plain')) e.preventDefault();
                addFiles(pasted);
              }}
              placeholder={`Message ${agent}…`}
              className="block max-h-40 min-h-[44px] w-full resize-none bg-transparent px-3 py-2 text-sm text-fg outline-none placeholder:text-dim" />
            <div className="flex items-center gap-1.5 px-1.5 pb-1.5">
              <input ref={picker} type="file" multiple hidden data-testid="chat-file-input" onChange={(e) => { addFiles([...(e.target.files ?? [])]); e.target.value = ''; }} />
              <IconButton label="Attach files (or paste, or drop)" onClick={() => picker.current?.click()} data-testid="chat-attach" disabled={files.length >= MAX_FILES}><Paperclip size={15} /></IconButton>
              <label className="flex min-w-0 items-center gap-1 rounded-md border border-line px-1.5 text-2xs text-dim hover:border-line2" title="Link this message to a work item">
                <span className="shrink-0">about</span>
                <select value={item} onChange={(e) => setItem(e.target.value)} data-testid="chat-item"
                  className="h-7 min-w-0 max-w-[180px] bg-transparent text-xs text-fg/90 outline-none">
                  <option value="">no work item</option>
                  {openItems.map((i) => <option key={i.id} value={i.id}>{i.id} · {i.title}</option>)}
                </select>
              </label>
              <span className="ml-auto hidden whitespace-nowrap text-2xs text-dim xl:inline">Enter sends · Shift+Enter: new line</span>
              <button aria-label="Send" title="Send (Enter)" disabled={busy || (!text.trim() && !files.length)} onClick={send} data-testid="chat-send"
                className="ml-auto grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#5eead4] text-[#06201a] transition-opacity disabled:opacity-30 xl:ml-0"><Send size={14} /></button>
            </div>
          </div>
        </div>
      </section>
    </div>,
    document.body,
  );
}
