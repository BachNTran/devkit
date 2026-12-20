// A work item's thread (WRK-11), reply box and details.
import { useState } from 'react';
import { FileText, MessageCircleQuestion, Send } from 'lucide-react';
import { useStore, useLive } from '../../store';
import type { ItemSource, NodeView, ThreadEntry, WorkItem } from '../../types';
import { findWorkItem, type ModelIndex } from '../../lib/model';
import { layerColor, statusColor, statusLabel, REVIEW } from '../../lib/theme';
import { goModule } from '../../lib/actions';
import { relTime } from '../../lib/hooks';
import { Dot, KV, Md, Section } from '../bits';
import { ItemMap } from '../ItemMap';

export function WorkItemThread({ ix, node }: { ix: ModelIndex; node: NodeView }) {
  const w = findWorkItem(ix, node);
  if (!w) return null;
  return (
    <>
    {!!w.from?.length && (
      <div className="flex flex-wrap items-center gap-1.5 px-4 pb-2 text-xs" data-testid="item-from">
        <span className="text-dim">from:</span>
        {w.from.map((src) => <SourceLink key={JSON.stringify(src)} src={src} ix={ix} />)}
      </div>
    )}
    <ItemMap w={w} />
    <Section title={`Thread · ${(w.thread ?? []).length}`}>
      <ThreadView item={w} />
      <ReplyBox item={w} />
    </Section>
    </>
  );
}

function ThreadView({ item }: { item: WorkItem }) {
  const local = useStore((s) => s.replies[item.id]);
  const entries: (ThreadEntry & { local?: boolean })[] = [...(item.thread ?? []), ...(local ?? []).map((r) => ({ at: r.at, from: 'human', kind: 'answer', text: r.text, local: true }))];
  if (!entries.length) return <div className="text-sm text-dim">No messages yet.</div>;
  return (
    <ol className="space-y-2.5" data-testid="thread" data-pick={`item:${item.id}`} data-pick-label={`${item.id} thread`}>
      {entries.map((t, i) => {
        const human = t.from === 'human' || t.from.startsWith('human');
        const q = t.kind === 'question';
        const open = q && t.open;
        return (
          <li key={i} className={`flex ${human ? 'justify-end' : ''}`}>
            <div
              className={`max-w-[92%] rounded-2xl border px-3 py-2.5 ${human ? 'rounded-br-md border-white/10 bg-white/[0.07]' : 'rounded-bl-md border-line bg-white/[0.02]'}`}
              style={open ? { borderColor: `${REVIEW}66`, background: `${REVIEW}10` } : undefined}
              data-open={open ? '1' : undefined}
            >
              <div className="mb-1 flex flex-wrap items-center gap-1.5 text-2xs text-dim">
                <span className="font-medium text-mute">{t.from}</span>
                <span className={`rounded px-1 py-px ${q ? 'text-[#f2b450]' : ''}`} style={{ background: 'rgba(255,255,255,0.05)' }}>{t.kind}</span>
                {open && <span className="inline-flex items-center gap-0.5 text-[#f2b450]"><MessageCircleQuestion size={11} /> open</span>}
                <span className="ml-auto pl-2">{t.local ? 'preview' : relTime(t.at)}</span>
              </div>
              <Md src={t.text} className="text-sm" />
              {!!t.files?.length && (
                <div className="mt-1.5 flex flex-wrap gap-1" data-testid="thread-files">
                  {t.files.map((f) => <span key={f} className="inline-flex items-center gap-1 rounded border border-line px-1 font-mono text-[10.5px] text-fg/75"><FileText size={10} />{f}</span>)}
                </div>
              )}
              {t.place && <div className="mt-1 font-mono text-2xs text-dim">on {t.place.module}{t.place.facet ? ` · ${t.place.facet}` : ''}{t.place.block ? `#${t.place.block}` : ''}</div>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function ReplyBox({ item }: { item: WorkItem }) {
  const live = useLive();
  const reply = useStore((s) => s.reply);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async () => {
    const t = text.trim();
    if (!t) return;
    setBusy(true);
    try {
      await reply(item.id, t);
      setText('');
    } catch {
      /* toast already shown */
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-3">
      <div className="flex items-end gap-2 rounded-xl border border-line2 bg-white/[0.02] p-1.5 focus-within:border-white/25">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) send(); }}
          rows={2}
          placeholder="Answer as human…"
          className="min-h-[40px] flex-1 resize-none bg-transparent px-2 py-1.5 text-sm text-fg outline-none placeholder:text-dim"
          data-testid="reply-input"
        />
        <button aria-label="Send reply" disabled={busy || !text.trim()} onClick={send}
          className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-fg text-bg disabled:opacity-30">
          <Send size={15} />
        </button>
      </div>
      {!live && <div className="mt-1.5 text-2xs text-dim">Preview — replies are not saved in the static build.</div>}
    </div>
  );
}

/** WRK-20: where the item came from, linking back: the chat message's thread, the inbox, the feedback's module. */
function SourceLink({ src, ix }: { src: ItemSource; ix: ModelIndex }) {
  const set = useStore((s) => s.set);
  const [kind, id] = Object.entries(src)[0] ?? ['', ''];
  const fb = kind === 'feedback' ? ix.model.feedback.find((f) => f.id === id) : undefined;
  const go = kind === 'chat' ? () => set({ panel: 'chat', chatAgent: id.split('#')[0], menu: null })
    : kind === 'inbox' ? () => set({ panel: 'attention', menu: null })
    : fb ? () => goModule(fb.module) : undefined;
  return (
    <button disabled={!go} onClick={go} data-testid="item-source" data-source={`${kind}:${id}`}
      title={fb ? `${fb.module}: ${fb.text}` : kind === 'chat' ? `message ${id.split('#')[1]} of the ${id.split('#')[0]} chat` : id}
      className="inline-flex h-7 items-center gap-1.5 rounded-md border border-line px-2 text-xs text-fg/90 enabled:hover:bg-white/[0.05]">
      <span className="text-dim">{kind}</span><span className="font-mono">{id}</span>
    </button>
  );
}

export function WorkItemBlock({ ix, node }: { ix: ModelIndex; node: NodeView }) {
  const w = findWorkItem(ix, node);
  if (!w) return null;
  const rel = w.release ? ix.release(w.release) : undefined;
  return (
    <>
      <Section title="Work item">
        <KV k="id"><span className="font-mono text-xs">{w.id}</span></KV>
        <KV k="status"><span className="inline-flex items-center gap-1.5"><Dot c={statusColor(w.status)} size={6} />{statusLabel(w.status)}</span></KV>
        {w.type && <KV k="type">{w.type}</KV>}
        {w.release && <KV k="release"><span className="font-mono text-xs">{w.release}</span>{rel?.title ? <span className="text-mute"> · {rel.title}</span> : null}</KV>}
        {w.owner && <KV k="owner">{w.owner}</KV>}
        {!!w.touches?.length && (
          <KV k="touches">
            <div className="flex flex-wrap gap-1.5">
              {w.touches.map((t) => {
                const m = ix.model.modules[t];
                return (
                  <button key={t} disabled={!m} onClick={() => goModule(t)} className="inline-flex h-7 items-center gap-1.5 rounded-md border border-line px-2 text-xs text-fg/90 enabled:hover:bg-white/[0.05]">
                    {m && <Dot c={layerColor(m.layer)} size={5} />}<span className="font-mono">{t}</span>
                  </button>
                );
              })}
            </div>
          </KV>
        )}
      </Section>
    </>
  );
}
