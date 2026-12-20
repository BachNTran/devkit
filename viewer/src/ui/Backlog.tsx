// The review backlog (WI-0046, WRK-16, SPEC §4.8): done work the owner has not looked at since he last marked
// it seen — items, changed modules, changed docs. Each row opens its source and its docs, facets and files, and
// is marked seen on its own or all at once (POST /api/seen). Live only.
import { useEffect, useState } from 'react';
import { CheckCheck, Check, ChevronRight, FileCode2, FileText, Network, Boxes } from 'lucide-react';
import { useStore, useLive } from '../store';
import { fetchBacklog, postSeen } from '../lib/source';
import { goItem, goModule } from '../lib/actions';
import { relTime } from '../lib/hooks';
import { openCode } from './CodeView';
import { PageShell } from './PrimaryBar';
import type { BacklogEntry, BacklogFeed, ModuleView } from '../types';

/** A workspace-relative file opens in the code view of the deepest module that holds it. */
export function openPath(rel: string) {
  const mods = Object.values(useStore.getState().model?.modules ?? {}) as ModuleView[];
  const m = mods.filter((x) => !x.path || rel.startsWith(`${x.path}/`)).sort((a, b) => (b.path?.length ?? 0) - (a.path?.length ?? 0))[0];
  if (m) openCode(m.id, m.path ? rel.slice(m.path.length + 1) : rel);
}

const KIND_LABEL = { item: 'Work items', module: 'Modules', doc: 'Docs' } as const;

function Link({ icon: I, label, title, onClick, testid }: { icon: typeof FileText; label: string; title?: string; onClick: () => void; testid: string }) {
  return (
    <button type="button" onClick={onClick} data-testid={testid} title={title ?? label}
      className="fx-click !inline-flex !w-auto max-w-[260px] !gap-1.5 !rounded-md px-2 py-1 text-2xs">
      <I size={12} className="shrink-0 text-[#5eead4]" aria-hidden />
      <span className="min-w-0 truncate font-mono text-fg/85">{label}</span>
    </button>
  );
}

function Row({ e, onSeen }: { e: BacklogEntry; onSeen: () => void }) {
  const open = () => (e.kind === 'item' ? goItem(e.id) : e.kind === 'module' ? goModule(e.id) : openPath(e.id));
  const files = e.kind === 'module' ? e.changed ?? [] : e.links.files;
  const more = Math.max(0, files.length - 3);
  return (
    <li className="rounded-xl border border-line bg-white/[0.015] p-2" data-testid="backlog-row" data-kind={e.kind} data-id={e.id}>
      <div className="flex items-center gap-2">
        <button onClick={open} className="fx-click min-h-[40px] flex-1 px-3 py-1.5" data-testid="backlog-open" title={`Open ${e.id}`}>
          <span className={`w-[58px] shrink-0 text-2xs font-medium ${e.change === 'new' ? 'text-[#5eead4]' : 'text-[#f2b450]'}`}>{e.change}</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm text-fg/90">{e.title}</span>
            <span className="block truncate text-2xs text-dim"><span className="font-mono">{e.id}</span>{e.seen ? ` · seen ${relTime(e.seen)}` : ' · never seen'}</span>
          </span>
          <ChevronRight size={14} className="fx-chev" aria-hidden />
        </button>
        <button onClick={onSeen} className="fx-btn shrink-0" data-testid="backlog-seen" title="Mark this one seen">
          <Check size={13} className="text-[#a3e635]" aria-hidden /> seen
        </button>
      </div>
      {(e.links.modules.length + e.links.docs.length + e.links.facets.length + files.length > 0) && (
        <div className="mt-1.5 flex flex-wrap gap-1.5 pl-1" data-testid="backlog-links">
          {e.links.facets.map((f) => { const [m, fc] = f.split('#'); return <Link key={f} icon={Network} label={f} title={`Open the ${fc} facet of ${m}`} testid="backlog-facet" onClick={() => useStore.getState().navigate({ module: m, facet: fc ?? '' })} />; })}
          {e.links.docs.map((d) => <Link key={d} icon={FileText} label={d} testid="backlog-doc" onClick={() => openPath(d)} />)}
          {e.kind !== 'module' && e.links.modules.map((m) => <Link key={m} icon={Boxes} label={m} testid="backlog-module" onClick={() => goModule(m)} />)}
          {files.slice(0, 3).map((f) => <Link key={f} icon={FileCode2} label={f} testid="backlog-file" onClick={() => openPath(f)} />)}
          {more > 0 && <span className="self-center text-2xs text-dim">+{more} more files</span>}
        </div>
      )}
    </li>
  );
}

export function BacklogPage() {
  const live = useLive();
  const say = useStore((s) => s.say);
  const [feed, setFeed] = useState<BacklogFeed | null>(null);
  const [err, setErr] = useState('');
  const load = () => fetchBacklog().then((f) => { setFeed(f); setErr(''); }, (e) => setErr(String((e as Error).message ?? e)));
  useEffect(() => { if (live) load(); }, [live]);
  const seen = (body: Parameters<typeof postSeen>[0]) => postSeen(body).then((r) => { say(`Marked ${r.marked} seen`); return load(); }, (e) => say(String((e as Error).message ?? e), 'err'));
  const groups = (['item', 'module', 'doc'] as const).map((k) => ({ k, list: feed?.entries.filter((e) => e.kind === k) ?? [] })).filter((g) => g.list.length);
  return (
    <PageShell title="Review" sub={feed ? `${feed.total} not seen yet` : 'done work you have not looked at'} testid="backlog-page">
      <div className="min-h-0 flex-1 overflow-y-auto p-3 md:p-5">
        <div className="mx-auto grid max-w-[860px] gap-4">
          {!live && <p className="text-sm text-mute">The review backlog needs the live hub: this page has no engine to ask.</p>}
          {err && <p className="text-sm text-[#e0736b]">{err}</p>}
          {feed && feed.total === 0 && <p className="py-8 text-center text-sm text-mute" data-testid="backlog-empty">Nothing new since you last looked.</p>}
          {feed && feed.total > 0 && (
            <div className="flex items-center gap-2">
              <span className="text-sm text-mute">Open a row to look, then mark it seen.</span>
              <button className="fx-btn ml-auto" data-testid="backlog-seen-all" onClick={() => seen({ all: true })}>
                <CheckCheck size={13} className="text-[#a3e635]" aria-hidden /> Mark all {feed.total} seen
              </button>
            </div>
          )}
          {groups.map((g) => (
            <section key={g.k} data-testid="backlog-group" data-kind={g.k}>
              <h2 className="mb-1.5 px-1 text-2xs font-medium uppercase tracking-[0.08em] text-dim">{KIND_LABEL[g.k]} <span className="font-normal normal-case tracking-normal">· {g.list.length}</span></h2>
              <ul className="grid gap-2">{g.list.map((e) => <Row key={e.kind + e.id} e={e} onSeen={() => seen({ [`${e.kind}s`]: [e.id] })} />)}</ul>
            </section>
          ))}
        </div>
      </div>
    </PageShell>
  );
}
