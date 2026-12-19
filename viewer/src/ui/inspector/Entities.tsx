// Kind-specific sections of a block popup: requirement, test case, artifact, release.
import { Check, ChevronRight, Clock, Lock, Minus, X } from 'lucide-react';
import { useStore } from '../../store';
import type { FacetView, NodeView } from '../../types';
import { findRelease, findRequirement, findTest, findNodeFor, type ModelIndex } from '../../lib/model';
import { statusColor, statusLabel, roleColor } from '../../lib/theme';
import { goEntity, goModule } from '../../lib/actions';
import { relTime } from '../../lib/hooks';
import { Dot, HashButton, KV, Section } from '../bits';
import { CodeLink } from '../CodeView';

export function ResultIcon({ r }: { r?: string }) {
  const c = statusColor(r);
  if (r === 'pass') return <Check size={13} color={c} strokeWidth={2.6} />;
  if (r === 'fail') return <X size={13} color={c} strokeWidth={2.6} />;
  if (r === 'stale') return <Clock size={12} color={c} />;
  return <Minus size={13} color={c} />;
}

/** Without a doc, a requirement's text or a work item's summary is the block's text. */

export function RequirementBlock({ ix, node }: { ix: ModelIndex; node: NodeView }) {
  const r = findRequirement(ix, node);
  if (!r) return null;
  const tests = ix.verifiers.get(r.id) ?? [];
  const parentOwner = r.parent ? ix.reqOwner.get(r.parent) : undefined;
  return (
    <Section title="Requirement">
      <KV k="id"><span className="font-mono text-xs">{r.id}</span></KV>
      {r.owner && <KV k="module"><button className="fx-link" onClick={() => goModule(r.owner!)}>{ix.model.modules[r.owner]?.title}</button></KV>}
      {r.parent && (
        <KV k="parent">
          {parentOwner ? (
            <button className="fx-link font-mono text-xs" onClick={() => goEntity(parentOwner, ['requirements'], r.parent!)}>{r.parent}</button>
          ) : <span className="font-mono text-xs">{r.parent}</span>}
        </KV>
      )}
      <div className="mt-2 text-xs text-dim">Verified by {tests.length ? '' : '— no tests'}</div>
      <ul className="mt-1 space-y-0.5">
        {tests.map((t) => {
          const owner = ix.testOwner.get(t.id)!;
          return (
            <li key={t.id}>
              <button className="flex min-h-[34px] w-full items-center gap-2 fx-row px-1.5 text-left text-sm " onClick={() => goEntity(owner, ['tests', 'requirements'], t.id)}>
                <ResultIcon r={t.result} />
                <span className="font-mono text-xs text-mute">{t.id}</span>
                <span className="min-w-0 truncate text-fg/90">{t.title}</span>
                <span className="ml-auto shrink-0 text-2xs text-dim">{t.env}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

export function TestBlock({ ix, node }: { ix: ModelIndex; node: NodeView }) {
  const t = findTest(ix, node);
  if (!t) return null;
  return (
    <Section title="Test case">
      <KV k="result"><span className="inline-flex items-center gap-1.5" style={{ color: statusColor(t.result) }}><ResultIcon r={t.result} />{statusLabel(t.result)}</span></KV>
      <KV k="env"><span className="font-mono text-xs">{t.env}</span></KV>
      {t.kind && <KV k="kind">{t.kind}</KV>}
      {(t.file || t.function) && <KV k="where"><span className="font-mono text-xs">{t.file}{t.function ? `::${t.function}` : ''}</span></KV>}
      {t.setup && <KV k="setup">{t.setup}</KV>}
      {!!t.checks?.length && (
        <KV k="checks">
          <ul className="space-y-1">
            {t.checks.map((c) => <li key={c} className="flex gap-2"><span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-dim" />{c}</li>)}
          </ul>
        </KV>
      )}
      {!!t.verifies?.length && (
        <KV k="verifies">
          <div className="flex flex-wrap gap-1">
            {t.verifies.map((v) => {
              const o = ix.reqOwner.get(v);
              return <button key={v} disabled={!o} onClick={() => o && goEntity(o, ['requirements', 'tests'], v)} className="fx-link font-mono text-xs">{v}</button>;
            })}
          </div>
        </KV>
      )}
    </Section>
  );
}

export function ArtifactBlock({ node, module }: { node: NodeView; module: string }) {
  const role = typeof node.data?.role === 'string' ? (node.data.role as string) : undefined;
  const path = typeof node.data?.path === 'string' ? (node.data.path as string) : node.label;
  const sha = typeof node.data?.sha256 === 'string' ? (node.data.sha256 as string) : undefined;
  return (
    <Section title="Artifact">
      {role && <KV k="role"><span className="inline-flex items-center gap-1.5"><Dot c={roleColor(role)} size={6} />{role}</span></KV>}
      <KV k="path"><CodeLink module={module} path={path} /></KV>
      {sha && <KV k="sha256"><HashButton hash={sha} full /></KV>}
    </Section>
  );
}

export function ReleaseBlock({ ix, node, facet }: { ix: ModelIndex; node: NodeView; facet: FacetView }) {
  const r = findRelease(ix, node);
  const select = useStore((s) => s.select);
  const focusNode = useStore((s) => s.focusNode);
  if (!r) return null;
  return (
    <Section title="Release">
      <KV k="status"><span className="inline-flex items-center gap-1.5"><Dot c={statusColor(r.status)} size={6} />{statusLabel(r.status)}{r.status !== 'planning' && <Lock size={11} className="text-dim" />}</span></KV>
      {r.locked_at && <KV k="locked">{relTime(r.locked_at)}</KV>}
      {r.goal && <KV k="goal">{r.goal}</KV>}
      {r.scope_hash && <KV k="scope"><HashButton hash={r.scope_hash} /></KV>}
      <div className="mt-2 text-xs text-dim">Items</div>
      <ul className="mt-1 space-y-0.5">
        {(r.items ?? []).map((id) => {
          const w = ix.workItem(id);
          const n = findNodeFor(facet, id);
          return (
            <li key={id}>
              <button className="flex min-h-[34px] w-full items-center gap-2 fx-row px-1.5 text-left text-sm " disabled={!n}
                onClick={() => { if (n) { select(n.id); focusNode(n.id); } }}>
                <Dot c={statusColor(w?.status)} size={6} />
                <span className="font-mono text-xs text-mute">{id}</span>
                <span className="min-w-0 truncate text-fg/90">{w?.title}</span>
                {n && <ChevronRight size={13} className="ml-auto shrink-0 text-dim" />}
              </button>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}
