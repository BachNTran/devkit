// Live agent status (WI-0043, WRK-14, SPEC §4.5): who is working, on which item and release, what
// they are doing now, their last report and state; plus the release being worked on and its progress.
// The feed comes from GET /api/agents and the SSE `agents` event (live mode only).
import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useState } from 'react';
import { BookOpen, Bot, CheckCircle2, ChevronDown, Clock, Footprints, GitFork, Terminal, X } from 'lucide-react';
import { useStore } from '../store';
import { watchAgents } from '../lib/source';
import { relTime } from '../lib/hooks';
import { statusColor, statusLabel } from '../lib/theme';
import { IconButton, OriginBadge } from './bits';
import { itemOrigin } from '../lib/origin';
import { goItem } from '../lib/actions';
import type { ActivityKind, AgentView } from '../types';

const STATE_C: Record<string, string> = { running: '#5eead4', waiting: '#f2b450', done: '#8da295' };

/** Subscribe once (App level). */
export function useAgentFeed() {
  useEffect(() => watchAgents((f) => useStore.getState().set({ agents: f })), []);
}

/** The primary-bar badge: running agents; amber when one went quiet. */
export function AgentsBadge() {
  const feed = useStore((s) => s.agents);
  const panel = useStore((s) => s.panel);
  const set = useStore((s) => s.set);
  if (!feed) return null;
  const running = feed.agents.filter((a) => a.state === 'running').length;
  const stale = feed.agents.filter((a) => a.stale).length;
  const c = stale ? '#f2b450' : running ? '#5eead4' : '#8da295';
  return (
    <button onClick={() => set({ panel: panel === 'agents' ? null : 'agents', menu: null })} data-testid="badge-agents" data-badge="agents"
      className={`fx-btn ${panel === 'agents' ? 'is-on' : ''}`}
      title={`${running} running${stale ? `, ${stale} quiet for 15 min` : ''}`}>
      <Bot size={13} style={{ color: c }} aria-hidden /><span className="text-dim max-2xl:hidden">agents</span>
      <span className="font-medium" style={{ color: c }}>{running}{stale ? ` · ${stale} quiet` : ''}</span>
    </button>
  );
}

/** WI-0053: online = a mint dot and what it is doing now; offline = a grey dot and when it was last seen.
 *  Colour always comes with the words. */
export function Presence({ a, testid }: { a?: AgentView; testid?: string }) {
  if (!a) return <span className="inline-flex items-center gap-1.5 text-xs text-dim" data-testid={testid} data-online="unknown"><span className="h-2 w-2 rounded-full border border-dim" aria-hidden />no status reported</span>;
  const online = a.online ?? false;
  const step = [...(a.activity ?? [])].reverse().find((x) => x.kind === 'step')?.text ?? a.doing;
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 text-xs" data-testid={testid} data-online={online ? '1' : '0'}>
      <span className={`h-2 w-2 shrink-0 rounded-full ${online ? 'bg-[#5eead4] shadow-[0_0_0_3px_rgba(94,234,212,0.18)]' : 'bg-[#5a6a60]'}`} aria-hidden />
      {online
        ? <span className="min-w-0 truncate text-fg/85"><span className="text-[#5eead4]">online</span>{step ? <> · working: {step}</> : null}</span>
        : <span className="min-w-0 truncate text-dim">offline · last seen {relTime(a.updated)}</span>}
    </span>
  );
}

const KIND_ICON: Record<ActivityKind, typeof Bot> = { step: Footprints, read: BookOpen, run: Terminal, spawn: GitFork, done: CheckCircle2 };
const KIND_C: Record<ActivityKind, string> = { step: '#cdd8d0', read: '#8da295', run: '#f2b450', spawn: '#5eead4', done: '#a3e635' };

/** WI-0053: the agent's live activity, newest first; the last 3 until unfolded. */
function Activity({ a }: { a: AgentView }) {
  const [all, setAll] = useState(false);
  const list = [...(a.activity ?? [])].reverse();
  if (!list.length) return null;
  const shown = all ? list : list.slice(0, 3);
  return (
    <div className="mt-2 border-t border-line pt-1.5" data-testid="agent-activity">
      <ul className="grid gap-0.5">
        {shown.map((x, i) => {
          const I = KIND_ICON[x.kind] ?? Footprints;
          return (
            <li key={`${x.at}-${i}`} className="flex items-start gap-1.5 text-xs" data-kind={x.kind}>
              <I size={12} className="mt-0.5 shrink-0" style={{ color: KIND_C[x.kind] ?? '#8da295' }} aria-label={x.kind} />
              <span className="min-w-0 flex-1 text-fg/85 [overflow-wrap:anywhere]">{x.text}</span>
              <span className="shrink-0 text-2xs text-dim">{relTime(x.at)}</span>
            </li>
          );
        })}
      </ul>
      {list.length > 3 && (
        <button onClick={() => setAll(!all)} aria-expanded={all} data-testid="agent-activity-more" className="fx-row mt-1 flex min-h-[30px] w-full items-center gap-1 px-1.5 text-2xs text-mute hover:text-fg">
          <ChevronDown size={12} className={`transition-transform ${all ? 'rotate-180' : ''}`} />
          {all ? 'Show the last 3' : `Show all ${list.length}`}
        </button>
      )}
    </div>
  );
}

function AgentCard({ a }: { a: AgentView }) {
  const ix = useStore((s) => s.ix)!;
  const item = a.item ? ix.workItem(a.item) : undefined;
  const last = a.log?.length ? a.log[a.log.length - 1] : undefined;
  const c = a.stale ? '#f2b450' : STATE_C[a.state] ?? '#8da295';
  return (
    <div className="rounded-lg border border-line px-3 py-2.5" data-testid="agent" data-agent={a.id} data-state={a.state} data-stale={a.stale ? '1' : undefined}>
      <div className="flex items-center gap-2">
        <Bot size={14} className="shrink-0" style={{ color: c }} />
        <span className="font-mono text-xs text-fg">{a.id}</span>
        {a.role && <span className="fx-chip">{a.role}</span>}
        {item && <OriginBadge o={itemOrigin(ix, item)} />}
        <span className="fx-status-chip ml-auto shrink-0" style={{ ['--sc' as string]: c }}>{a.stale ? 'quiet' : a.state}</span>
      </div>
      <div className="mt-1"><Presence a={a} testid="agent-presence" /></div>
      {a.doing && <div className="mt-1.5 text-sm text-fg/90" data-testid="agent-doing">{a.doing}</div>}
      {(a.item || a.release) && (
        <button disabled={!item} onClick={() => item && goItem(item.id)} className="mt-1 block w-full truncate text-left text-xs text-mute enabled:hover:text-fg" data-testid="agent-item">
          {a.item && <span className="font-mono">{a.item}</span>}{item ? ` · ${item.title}` : ''}{a.release ? <span className="text-dim"> · {a.release}</span> : null}
        </button>
      )}
      <div className="mt-1 flex items-center gap-1 text-2xs text-dim">
        <Clock size={10} />
        {last ? <>last report {relTime(last.at)}{last.doing && last.doing !== a.doing ? ` · ${last.doing}` : ''}</> : <>updated {relTime(a.updated)}</>}
        <span className="ml-auto">since {relTime(a.started)}</span>
      </div>
      <Activity a={a} />
    </div>
  );
}

export function AgentsPanel() {
  const feed = useStore((s) => s.agents);
  const panel = useStore((s) => s.panel);
  const set = useStore((s) => s.set);
  const ix = useStore((s) => s.ix);
  if (panel !== 'agents' || !feed) return null;
  const order = { running: 0, waiting: 1, done: 2 } as Record<string, number>;
  const agents = [...feed.agents].sort((x, y) => (order[x.state] ?? 3) - (order[y.state] ?? 3));
  // WI-0051: by role, then by the topic of the item each one is on; the group with someone running first
  const topicOf = (a: AgentView) => (a.item ? ix?.workItem(a.item)?.topic : undefined) ?? '-';
  const groups = [...new Set(agents.map((a) => a.role || 'agent'))].map((role) => {
    const mine = agents.filter((a) => (a.role || 'agent') === role);
    return { role, n: mine.length, topics: [...new Set(mine.map(topicOf))].map((topic) => ({ topic, agents: mine.filter((a) => topicOf(a) === topic) })) };
  });
  return createPortal(
    <div className="fixed bottom-3 right-3 top-14 z-[60] flex w-[min(460px,calc(100vw-24px))] flex-col overflow-hidden rounded-xl border border-line bg-s2 shadow-pop" data-testid="agents-panel" role="dialog" aria-label="Agents">
      <div className="flex items-center border-b border-line px-3 py-2.5">
        <span className="text-sm font-medium">Agents</span>
        <span className="ml-2 text-xs text-dim">live · {relTime(feed.at)}</span>
        <IconButton label="Close" className="ml-auto -mr-1" onClick={() => set({ panel: null })}><X size={14} /></IconButton>
      </div>
      <div className="min-h-0 flex-1 space-y-2 overflow-auto p-2">
        {feed.releases.map((r) => (
          <div key={r.id} className="rounded-lg border border-line bg-white/[0.02] px-3 py-2" data-testid="agents-release" data-release={r.id}>
            <div className="flex items-center gap-2 text-sm">
              <span className="font-mono text-xs text-mute">{r.id}</span>
              <span className="min-w-0 truncate text-fg/90">{r.title}</span>
              <span className="fx-status-chip ml-auto shrink-0" style={{ ['--sc' as string]: statusColor(r.status) }}>{statusLabel(r.status)}</span>
            </div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/[0.06]"><div className="h-full rounded-full bg-[#a3e635]" style={{ width: `${(100 * r.done) / Math.max(1, r.items)}%` }} /></div>
            <div className="mt-1 text-2xs text-dim">{r.done}/{r.items} items done</div>
          </div>
        ))}
        {agents.length === 0 && <div className="px-3 py-6 text-center text-sm text-mute">No agent has reported yet.</div>}
        {groups.map((g) => (
          <section key={g.role} data-testid="agents-group" data-role={g.role} className="pt-1">
            <div className="mb-1 flex items-center gap-2 px-1 text-2xs font-medium uppercase tracking-[0.08em] text-dim">
              {g.role}<span className="font-normal normal-case tracking-normal">· {g.n}</span>
            </div>
            {g.topics.map((t) => (
              <div key={t.topic} data-testid="agents-topic" data-topic={t.topic} className="mb-2">
                <div className="mb-1 px-1 text-2xs text-mute">{t.topic === '-' ? 'no topic' : t.topic}</div>
                <div className="space-y-2">{t.agents.map((a) => <AgentCard key={a.id} a={a} />)}</div>
              </div>
            ))}
          </section>
        ))}
      </div>
    </div>,
    document.body,
  );
}
