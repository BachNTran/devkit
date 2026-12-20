// The module popup: README, feedback, what changed since approval, verification, interfaces, children, files.
import { useMemo, useState } from 'react';
import { ChevronRight, ShieldCheck, Hand } from 'lucide-react';
import { useStore, useFeedback, useLive } from '../../store';
import type { FileDiff, ModuleView } from '../../types';
import { changedUnder, shortHash } from '../../lib/model';
import { layerColor, statusColor, statusLabel, roleColor } from '../../lib/theme';
import { goModule } from '../../lib/actions';
import { fetchDiff } from '../../lib/source';
import { relTime } from '../../lib/hooks';
import { Chip, Dot, HashButton, KV, LayerChip, Md, OriginBadge, Section, StatusBadge } from '../bits';
import { moduleOrigin } from '../../lib/origin';
import { CodeLink, OpenInEditor } from '../CodeView';
import { FeedbackList } from './Feedback';
import { leaves } from '../../lib/docs';
import { RelatedGraph } from '../RelatedGraph';

// ------------------------------------------------------------------ module
const CHANGE_COLOR: Record<string, string> = { added: '#a3e635', modified: '#f2b450', removed: '#e0736b' };

function DiffView({ d }: { d: FileDiff }) {
  if (d.patch === null) return <div className="px-3 py-2 text-2xs text-dim">{d.note ?? 'No diff available.'}</div>;
  const lines = d.patch.split('\n').slice(4); // drop the Index/===/---/+++ header
  return (
    <pre className="max-h-80 overflow-auto bg-black/30 px-3 py-2 font-mono text-[11px] leading-[1.5]" data-testid="diff">
      {lines.map((l, i) => (
        <div key={i} style={{ color: l.startsWith('+') ? '#a3e635' : l.startsWith('-') ? '#e0736b' : l.startsWith('@@') ? '#5eead4' : undefined }} className={l.startsWith('+') || l.startsWith('-') || l.startsWith('@@') ? '' : 'text-dim'}>{l || ' '}</div>
      ))}
    </pre>
  );
}

/** What changed since the last approval: this module's files, and which modules inside it changed. */
function SinceApprovalSection({ mod }: { mod: ModuleView }) {
  const live = useLive();
  const ix = useStore((s) => s.ix)!;
  const [open, setOpen] = useState<string | null>(null);
  const [diff, setDiff] = useState<FileDiff | null>(null);
  const sa = mod.sinceApproval;
  const inside = useMemo(() => changedUnder(ix, mod.id).filter((x) => x.id !== mod.id), [ix, mod.id]);
  const toggle = (p: string) => {
    if (open === p) return setOpen(null);
    setOpen(p); setDiff(null);
    if (live) fetchDiff(mod.id, p).then(setDiff).catch((e) => setDiff({ module: mod.id, path: p, change: 'modified', patch: null, note: String(e.message ?? e) }));
  };
  return (
    <Section title="Since last approval" right={sa ? <span className="text-2xs text-dim">{relTime(sa.at)} · {sa.by}</span> : undefined}>
      {!sa ? <div className="text-sm text-dim">Never approved.</div>
        : sa.changed.length === 0 ? <div className="text-sm text-[#a3e635]">Nothing changed here.</div> : (
          <div className="overflow-hidden rounded-xl border border-line" data-testid="since-approval">
            {sa.changed.map((c, i) => (
              <div key={c.path} className={i ? 'border-t border-line' : ''}>
                <button className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-white/[0.04]" onClick={() => toggle(c.path)}>
                  <Dot c={CHANGE_COLOR[c.change]} size={6} />
                  <span className="min-w-0 flex-1 truncate font-mono text-xs text-fg">{c.path}</span>
                  <span className="text-2xs" style={{ color: CHANGE_COLOR[c.change] }}>{c.change}</span>
                </button>
                {open === c.path && (live ? (diff ? <DiffView d={diff} /> : <div className="px-3 py-2 text-2xs text-dim">Loading…</div>)
                  : <div className="px-3 py-2 text-2xs text-dim">The diff needs the live server.</div>)}
              </div>
            ))}
          </div>
        )}
      {inside.length > 0 && (
        <div className="mt-2">
          <div className="mb-1 text-2xs text-dim">Changed inside · {inside.length}</div>
          {inside.map((x) => (
            <button key={x.id} className="flex w-full items-center gap-2 fx-row px-2 py-1.5 text-left text-sm text-mute  hover:text-fg" onClick={() => goModule(x.id)}>
              <Dot c="#f2b450" size={6} /><span className="min-w-0 flex-1 truncate">{x.title}</span>
              <span className="text-2xs text-dim">{x.files} file{x.files === 1 ? '' : 's'}</span>
            </button>
          ))}
        </div>
      )}
    </Section>
  );
}

export function ModuleInspector({ mod }: { mod: ModuleView }) {
  const ix = useStore((s) => s.ix)!;
  const approvals = useStore((s) => s.approvals);
  const fb = useFeedback();
  const modFb = fb.filter((f) => f.module === mod.id);
  const readme = (mod.path ? `${mod.path}/` : '') + (mod.readmeFile ?? 'README.md');
  const readmeLeaf = useMemo(() => leaves(ix.model.docs ?? []).find((l) => l.path === readme), [ix, readme]);
  const approved = mod.approved || approvals[`${mod.id}|module`] === mod.hash;
  const byRole = useMemo(() => {
    const g = new Map<string, typeof mod.artifacts>();
    for (const a of mod.artifacts) g.set(a.role, [...(g.get(a.role) ?? []), a]);
    return [...g.entries()];
  }, [mod]);
  const ifaceLink = (ref: string) => {
    const mid = ref.split('#')[0];
    const m = ix.model.modules[mid];
    return m ? (
      <button className="fx-link font-mono text-xs" onClick={() => goModule(mid, 'interfaces')}>{ref}</button>
    ) : <span className="font-mono text-xs text-[#e0736b]" title="Not in this workspace">{ref}</span>;
  };
  return (
    <div data-testid="inspector-module">
      <div className="px-4 pb-3 pt-4">
        <div className="mb-2 flex flex-wrap items-center gap-1.5">
          <OriginBadge o={moduleOrigin(ix, mod.id)} />
          <Chip>{mod.kind}</Chip>
          {mod.layer !== 'workspace' && <LayerChip layer={mod.layer} />}
          {mod.language && <Chip mono>{mod.language}</Chip>}
        </div>
        <h2 className="text-[15px] font-semibold leading-snug text-fg">{mod.title}</h2>
        <div className="mt-0.5 font-mono text-2xs text-dim">{mod.id}{mod.path ? ` · ${mod.path}` : ''}</div>
        <p className="mt-2 text-sm text-mute">{mod.summary}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <StatusBadge status={mod.status} />
          <HashButton hash={mod.hash} />
          {mod.closure && <span className="text-2xs text-dim">closure <HashButton hash={mod.closure} /></span>}
        </div>
      </div>
      <Section title="Related">
        <div data-testid="module-related"><RelatedGraph modId={mod.id} leaf={readmeLeaf} onOpen={(to) => 'doc' in to ? useStore.getState().set({ page: 'docs', doc: to.doc }) : goModule(to.module)} /></div>
      </Section>
      {mod.readme ? (
        <Section title="README" right={<span className="font-mono text-2xs text-dim">{mod.path ? `${mod.path}/` : ''}{mod.readmeFile ?? 'README.md'}</span>}>
          <div className="max-h-[360px] overflow-y-auto pr-1" data-testid="module-readme" data-pick={`doc:${mod.path ? `${mod.path}/` : ''}${mod.readmeFile ?? 'README.md'}`} data-pick-label={`${mod.title} README`}><Md src={mod.readme} /></div>
        </Section>
      ) : mod.description && <Section title="About"><Md src={mod.description} /></Section>}
      {modFb.length > 0 && <FeedbackList items={modFb} testid="module-feedback" showBlock />}
      <SinceApprovalSection mod={mod} />

      <Section title="Verification" right={
        approved ? <span className="inline-flex items-center gap-1 text-2xs text-[#a3e635]"><ShieldCheck size={12} /> approved</span>
          : <span className="text-2xs text-dim" title="Right-click the canvas to approve the module">not approved</span>
      }>
        {mod.verify.length === 0 ? <div className="text-sm text-dim">No verification environments.</div> : (
          <div className="overflow-hidden rounded-xl border border-line">
            {mod.verify.map((v, i) => (
              <div key={v.env} className={`flex items-start gap-3 px-3 py-2.5 ${i ? 'border-t border-line' : ''}`}>
                <Dot c={statusColor(v.status)} size={7} />
                <div className="-mt-1 min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs text-fg">{v.env}</span>
                    {v.manual && <span className="inline-flex items-center gap-0.5 text-2xs text-dim" title="Manual procedure"><Hand size={11} /> manual</span>}
                    <span className="ml-auto text-2xs" style={{ color: statusColor(v.status) }}>{statusLabel(v.status)}</span>
                  </div>
                  {v.title && <div className="mt-0.5 text-xs text-mute">{v.title}</div>}
                  {v.record ? (
                    <div className="mt-1 text-2xs text-dim">{v.record.summary ?? v.record.result} · {relTime(v.record.at)} · {v.record.by}</div>
                  ) : <div className="mt-1 text-2xs text-dim">no record</div>}
                </div>
              </div>
            ))}
          </div>
        )}
      </Section>

      {(mod.provides.length > 0 || mod.requires.length > 0 || mod.implements.length > 0) && (
        <Section title={`Interfaces · ${mod.provides.length + mod.requires.length + mod.implements.length}`} fold testid="module-interfaces">
          {mod.provides.map((p) => (
            <div key={p.id} className="mb-3 rounded-xl border border-line p-3">
              <div className="flex items-center gap-2">
                <span className="text-2xs text-dim">provides</span>
                <span className="font-mono text-xs text-fg">{p.id}</span>
                {p.header && <span className="ml-auto truncate font-mono text-2xs text-dim">{p.header}</span>}
              </div>
              {p.summary && <div className="mt-1 text-xs text-mute">{p.summary}</div>}
              {!!p.operations?.length && (
                <ul className="mt-2 space-y-1.5">
                  {p.operations.map((o) => (
                    <li key={o.name}>
                      <code className="block rounded-md bg-black/40 px-2 py-1.5 font-mono text-[11px] leading-4 text-fg/90 [overflow-wrap:anywhere]">{o.signature ?? o.name}</code>
                      {o.summary && <div className="mt-0.5 px-0.5 text-2xs text-dim">{o.summary}</div>}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
          {mod.requires.map((r) => (
            <KV key={r.interface} k={r.as ? `requires · ${r.as}` : 'requires'}>
              {ifaceLink(r.interface)}
              {!r.resolved && <span className="ml-1.5 text-2xs text-[#e0736b]">unresolved</span>}
              {r.summary && <div className="text-xs text-dim">{r.summary}</div>}
            </KV>
          ))}
          {mod.implements.map((i) => <KV key={i} k="implements">{ifaceLink(i)}</KV>)}
        </Section>
      )}

      {mod.children.length > 0 && (
        <Section title={`Sub-modules · ${mod.children.length}`}>
          <ul className="space-y-1.5">
            {mod.children.map((c) => {
              const m = ix.model.modules[c];
              if (!m) return null;
              return (
                <li key={c}>
                  <button onClick={() => goModule(c)} className="fx-click min-h-[44px] gap-2.5 px-2.5 py-1.5" data-testid="submodule">
                    <span className="h-5 w-[3px] shrink-0 rounded-full" style={{ background: layerColor(m.layer) }} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm text-fg">{m.title}</span>
                      <span className="block truncate text-2xs text-dim">{m.kind} · {m.summary}</span>
                    </span>
                    {m.status !== 'none' && <Dot c={statusColor(m.status)} size={6} />}
                    <ChevronRight size={14} className="fx-chev" />
                  </button>
                </li>
              );
            })}
          </ul>
        </Section>
      )}

      {byRole.length > 0 && (
        <Section title={`Artifacts · ${mod.artifacts.length}`} fold testid="module-artifacts" right={<OpenInEditor rel={mod.path} label="Open in editor" />}>
          {byRole.map(([role, arts]) => (
            <div key={role} className="mb-2.5">
              <div className="mb-1 flex items-center gap-1.5 text-2xs text-dim"><Dot c={roleColor(role)} size={5} />{role}</div>
              <ul>
                {arts.map((a) => (
                  <li key={a.path} className="flex min-h-[24px] items-center gap-2 pl-3">
                    <CodeLink module={mod.id} path={a.path} className="flex-1" />
                    <span className="shrink-0 font-mono text-2xs text-dim">{shortHash(a.sha256)}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </Section>
      )}
    </div>
  );
}
