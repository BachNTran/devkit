// Usage and cost (WI-0047, WI-0055; WRK-17, WRK-19; SPEC §4.9): an Analysis page with one view per release and one
// per work item — tokens in, out and cache, split director vs agents, cost (or "unpriced" where the rates are not
// known), and a small timeline of who worked on an item; plus a compact usage summary beside the director chat.
// Live only: GET /api/usage reads the server's Claude Code session logs; nothing here is stored.
import { useEffect, useMemo, useState } from 'react';
import { BarChart3, ChevronRight, RefreshCw } from 'lucide-react';
import { useStore, useLive } from '../store';
import { fetchUsage } from '../lib/source';
import { goItem } from '../lib/actions';
import { relTime } from '../lib/hooks';
import { statusColor, statusLabel } from '../lib/theme';
import { PageShell } from './PrimaryBar';
import type { UsageFeed, UsageTally } from '../types';

export const fmtTokens = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(Math.round(n)));
/** Cost in USD; "unpriced" when no message of the tally has a full rate, "+ unpriced" when only some have. */
export function fmtCost(t?: UsageTally): string {
  if (!t || !t.messages) return '—';
  if (t.unpriced >= t.messages) return 'unpriced';
  const usd = t.cost >= 100 ? `$${t.cost.toFixed(0)}` : `$${t.cost.toFixed(2)}`;
  return t.unpriced > 0 ? `${usd} + unpriced` : usd;
}
const COLS = [['input', 'in'], ['output', 'out'], ['cache_write', 'cache write'], ['cache_read', 'cache read']] as const;
const today = () => new Date().toISOString().slice(0, 10);

/** Director vs agents vs total: tokens of each type and the cost. */
function Split({ director, agent, total }: { director: UsageTally; agent: UsageTally; total: UsageTally }) {
  const rows = [['director', director], ['agents', agent], ['total', total]] as const;
  return (
    <table className="w-full text-right text-xs" data-testid="usage-split">
      <thead><tr className="text-2xs text-dim">
        <th className="py-1 text-left font-normal">who</th>
        {COLS.map(([, l]) => <th key={l} className="px-2 py-1 font-normal">{l}</th>)}
        <th className="py-1 pl-2 font-normal">cost</th>
      </tr></thead>
      <tbody>
        {rows.map(([who, t]) => (
          <tr key={who} className={`border-t border-line ${who === 'total' ? 'font-medium text-fg' : 'text-fg/85'}`} data-row={who}>
            <td className="py-1.5 text-left">{who}<span className="ml-1 text-2xs font-normal text-dim">{t.messages ? `${t.messages} msg` : ''}</span></td>
            {COLS.map(([k]) => <td key={k} className="px-2 py-1.5 font-mono">{fmtTokens(t.tokens[k])}</td>)}
            <td className={`py-1.5 pl-2 font-mono ${fmtCost(t).includes('unpriced') ? 'text-[#f2b450]' : ''}`} data-testid="usage-cost">{fmtCost(t)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Who worked on an item and when: one lane per actor (agent status windows as bars, thread entries as dots). */
function Timeline({ item }: { item: string }) {
  const it = useStore((s) => s.ix?.workItem(item));
  const agents = useStore((s) => s.agents);
  const lanes = useMemo(() => {
    const m = new Map<string, { bars: [number, number][]; dots: { t: number; kind: string; text: string }[] }>();
    const lane = (who: string) => m.get(who) ?? (m.set(who, { bars: [], dots: [] }), m.get(who)!);
    for (const a of agents?.agents ?? []) if (a.item === item) lane(a.id).bars.push([Date.parse(a.started), Date.parse(a.updated)]);
    for (const e of it?.thread ?? []) if (e.at) lane(e.from.replace(/^agent:/, '')).dots.push({ t: Date.parse(e.at), kind: e.kind, text: e.text });
    return [...m.entries()];
  }, [agents, it, item]);
  const ts = lanes.flatMap(([, l]) => [...l.bars.flat(), ...l.dots.map((d) => d.t)]).filter(Number.isFinite);
  if (!ts.length) return <p className="text-xs text-dim">No status reports or thread entries for this item yet.</p>;
  const t0 = Math.min(...ts), t1 = Math.max(...ts), span = Math.max(1, t1 - t0);
  const x = (t: number) => `${(100 * (t - t0)) / span}%`;
  const dotC = (k: string, text: string) => (k === 'report' && /fail|error|retry/i.test(text) ? '#e0736b' : k === 'question' ? '#f2b450' : k === 'report' ? '#a3e635' : '#8da295');
  return (
    <div data-testid="usage-timeline">
      <ul className="grid gap-1.5">
        {lanes.map(([who, l]) => (
          <li key={who} className="flex items-center gap-2 text-2xs" data-lane={who}>
            <span className="w-[104px] shrink-0 truncate font-mono text-fg/85" title={who}>{who}</span>
            <span className="relative h-4 flex-1 rounded bg-white/[0.04]">
              {l.bars.map(([a, b], i) => <span key={i} className="absolute top-1 h-2 rounded bg-[#5eead4]/50" style={{ left: x(a), width: `max(3px, ${(100 * (b - a)) / span}%)` }} title={`status window ${new Date(a).toLocaleString('en-GB')} – ${new Date(b).toLocaleString('en-GB')}`} />)}
              {l.dots.map((d, i) => <span key={i} className="absolute top-0.5 h-3 w-1.5 -translate-x-1/2 rounded-sm" style={{ left: x(d.t), background: dotC(d.kind, d.text) }} title={`${d.kind} · ${new Date(d.t).toLocaleString('en-GB')} · ${d.text}`} />)}
            </span>
          </li>
        ))}
      </ul>
      <div className="mt-1.5 flex flex-wrap gap-x-3 pl-[112px] text-2xs text-dim">
        <span>{new Date(t0).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
        <span className="ml-auto">{new Date(t1).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
      </div>
      <div className="mt-1 flex flex-wrap gap-x-3 pl-[112px] text-2xs text-dim">
        <span><span className="text-[#5eead4]">bar</span> working (status)</span><span><span className="text-[#a3e635]">report</span></span>
        <span><span className="text-[#f2b450]">question</span></span><span><span className="text-[#e0736b]">report of a failure or retry</span></span><span>note</span>
      </div>
    </div>
  );
}

export function AnalysisPage() {
  const live = useLive();
  const ix = useStore((s) => s.ix)!;
  const [feed, setFeed] = useState<UsageFeed | null>(null);
  const [err, setErr] = useState('');
  const [mode, setMode] = useState<'release' | 'item'>('release');
  const [pick, setPick] = useState<string>('');
  const load = () => fetchUsage().then((f) => { setFeed(f); setErr(''); }, (e) => setErr(String((e as Error).message ?? e)));
  useEffect(() => { if (live) load(); }, [live]);

  const rels = [...ix.model.work.releases].reverse();
  const relUse = (id: string) => feed?.byRelease.find((r) => r.release === id);
  const itemUse = (id: string) => feed?.byItem.find((r) => r.item === id);
  const rel = mode === 'release' ? rels.find((r) => r.id === pick) ?? rels.find((r) => r.status === 'in_progress') ?? rels[0] : undefined;
  const items = feed?.byItem ?? [];
  const itemId = mode === 'item' ? (pick && ix.workItem(pick) ? pick : items[0]?.item ?? '') : '';
  const openItem = (id: string) => { setMode('item'); setPick(id); };

  return (
    <PageShell title="Analysis" sub={feed ? `usage from ${feed.logs.files} session logs · ${feed.rates.count} rates` : 'tokens and cost per release and work item'} testid="analysis-page">
      <div className="flex shrink-0 items-center gap-1.5 border-b border-line px-3 py-2 md:px-5" role="tablist" aria-label="View">
        {(['release', 'item'] as const).map((m) => (
          <button key={m} role="tab" aria-selected={mode === m} onClick={() => { setMode(m); setPick(''); }} data-testid={`analysis-mode-${m}`}
            className={`fx-btn ${mode === m ? 'is-on' : ''}`}>{m === 'release' ? 'Per release' : 'Per work item'}</button>
        ))}
        {feed && <span className="ml-3 text-2xs text-dim">all time: <span className="font-mono text-fg/85">{fmtCost(feed.total)}</span> · {fmtTokens(feed.total.tokens.output)} out</span>}
        <button className="fx-btn ml-auto" onClick={load} disabled={!live} title="Read the logs again"><RefreshCw size={12} aria-hidden /> refresh</button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-3 md:p-5">
        <div className="mx-auto grid max-w-[900px] gap-4">
          {!live && <p className="text-sm text-mute">Usage needs the live hub: it is read from the server's Claude Code logs.</p>}
          {err && <p className="text-sm text-[#e0736b]">{err}</p>}
          {feed && !feed.logs.found && <p className="text-sm text-[#f2b450]">No Claude Code logs found on the server.</p>}
          {feed && !!feed.unpricedModels.length && (
            <p className="text-2xs text-[#f2b450]" data-testid="usage-unpriced">unpriced: no rate for {feed.unpricedModels.join(', ')} — add it to {feed.rates.file}</p>
          )}
          {feed && mode === 'release' && (
            <>
              <div className="no-scrollbar flex gap-1.5 overflow-x-auto" role="tablist" aria-label="Releases">
                {rels.map((r) => (
                  <button key={r.id} role="tab" aria-selected={r.id === rel?.id} onClick={() => setPick(r.id)} data-testid="analysis-release-tab" data-release={r.id}
                    className={`fx-click !w-auto shrink-0 px-3 py-1.5 ${r.id === rel?.id ? 'is-on' : ''}`}>
                    <span className="flex flex-col text-left">
                      <span className="text-sm text-fg">{r.title}</span>
                      <span className="text-2xs text-dim"><span className="font-mono">{r.id}</span> · {fmtCost(relUse(r.id)?.total)}</span>
                    </span>
                  </button>
                ))}
              </div>
              {rel && (
                <section className="grid gap-3" data-testid="analysis-release" data-release={rel.id}>
                  {relUse(rel.id) ? <Split {...relUse(rel.id)!} /> : <p className="text-sm text-mute">No usage attributed to {rel.id} yet.</p>}
                  <h2 className="px-1 text-2xs font-medium uppercase tracking-[0.08em] text-dim">Work items</h2>
                  <ul className="grid gap-1.5">
                    {(rel.items ?? []).map((id) => {
                      const u = itemUse(id); const w = ix.workItem(id);
                      return (
                        <li key={id}>
                          <button onClick={() => openItem(id)} className="fx-click min-h-[40px] px-3 py-1.5 text-sm" data-testid="analysis-release-item" data-item={id}>
                            <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: statusColor(w?.status) }} aria-hidden />
                            <span className="min-w-0 flex-1 truncate text-fg/90"><span className="font-mono text-xs text-mute">{id}</span> {w?.title}</span>
                            <span className="shrink-0 font-mono text-2xs text-dim">{u ? `${fmtTokens(u.total.tokens.output)} out` : 'no usage'}</span>
                            <span className={`w-[110px] shrink-0 text-right font-mono text-xs ${fmtCost(u?.total).includes('unpriced') ? 'text-[#f2b450]' : 'text-fg/85'}`}>{fmtCost(u?.total)}</span>
                            <ChevronRight size={14} className="fx-chev" aria-hidden />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}
            </>
          )}
          {feed && mode === 'item' && (
            <div className="grid gap-4 md:grid-cols-[240px_1fr]">
              <nav className="grid content-start gap-1" aria-label="Work items" data-testid="analysis-items">
                {items.length === 0 && <p className="text-sm text-mute">No usage attributed to a work item yet.</p>}
                {items.map((u) => (
                  <button key={u.item} onClick={() => setPick(u.item)} aria-current={u.item === itemId} data-item={u.item}
                    className={`fx-row flex min-h-[34px] items-center gap-2 px-2 text-left text-sm ${u.item === itemId ? 'is-on' : 'text-mute hover:text-fg'}`}>
                    <span className="font-mono text-xs">{u.item}</span>
                    <span className="ml-auto font-mono text-2xs">{fmtCost(u.total)}</span>
                  </button>
                ))}
              </nav>
              {itemId && (() => {
                const u = itemUse(itemId); const w = ix.workItem(itemId);
                return (
                  <section className="grid content-start gap-3" data-testid="analysis-item" data-item={itemId}>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs text-mute">{itemId}</span>
                      <span className="text-[15px] font-semibold text-fg">{w?.title}</span>
                      {w && <span className="fx-status-chip" style={{ ['--sc' as string]: statusColor(w.status) }}>{statusLabel(w.status)}</span>}
                      <button className="fx-btn ml-auto" onClick={() => goItem(itemId)}>Open item <ChevronRight size={13} className="text-[#5eead4]" /></button>
                    </div>
                    {u ? <Split {...u} /> : <p className="text-sm text-mute">No usage attributed to {itemId} yet.</p>}
                    {!!u?.agents.length && <p className="text-2xs text-dim">agents: <span className="font-mono text-fg/85">{u.agents.join(', ')}</span>{u.release ? <> · release <span className="font-mono">{u.release}</span></> : null}</p>}
                    <h2 className="px-1 text-2xs font-medium uppercase tracking-[0.08em] text-dim">Who worked on it</h2>
                    <Timeline item={itemId} />
                  </section>
                );
              })()}
            </div>
          )}
        </div>
      </div>
    </PageShell>
  );
}

/** WRK-19: today's usage, compact, beside the director chat; opens the Analysis page. */
export function ChatUsage() {
  const live = useLive();
  const set = useStore((s) => s.set);
  const [u, setU] = useState<UsageFeed | null>(null);
  useEffect(() => {
    if (!live) return;
    let on = true;
    const pull = () => fetchUsage({ from: today() }).then((f) => on && setU(f), () => {});
    pull();
    const t = setInterval(pull, 60_000);
    return () => { on = false; clearInterval(t); };
  }, [live]);
  if (!u) return null;
  const t = u.total.tokens;
  return (
    <button onClick={() => set({ page: 'analysis', panel: null, menu: null })} data-testid="chat-usage" title={`Usage today, read ${relTime(u.at)} — open Analysis`}
      className="fx-click mt-2 !flex-col !items-stretch !gap-0.5 px-2 py-1.5 text-2xs">
      <span className="flex items-center gap-1 text-dim"><BarChart3 size={11} className="text-[#5eead4]" aria-hidden /> today<ChevronRight size={11} className="fx-chev" aria-hidden /></span>
      <span className="font-mono text-fg/85">{fmtTokens(t.input)} in · {fmtTokens(t.output)} out</span>
      <span className="font-mono text-fg/85">{fmtTokens(t.cache_read + t.cache_write)} cache</span>
      <span className={`font-mono ${fmtCost(u.total).includes('unpriced') ? 'text-[#f2b450]' : 'text-fg'}`} data-testid="chat-usage-cost">{fmtCost(u.total)}</span>
      <span className="text-dim">director {fmtCost(u.byRole.director)} · agents {fmtCost(u.byRole.agent)}</span>
    </button>
  );
}
