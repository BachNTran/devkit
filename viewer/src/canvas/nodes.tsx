import { memo } from 'react';
import { Handle, Position, type NodeProps, type Node } from '@xyflow/react';
import {
  Clock, Plug, FileText, Terminal, User, Bot, Lock, Check, X, Minus, ChevronRight,
  Layers, Radio, ArrowUpRight, MessageCircleQuestion, Play, Square, Tag, MessageSquare, Eye, Sparkles,
} from 'lucide-react';
import type { NodeView, Review } from '../types';
import type { DraftMark } from '../lib/draft';
import { lookOf, shapePad, shapePath, type Look, type Shape } from '../lib/shapes';
import { kindOf, middleEllipsis, splitIdLabel, F_MONO } from '../lib/measure';
import { layerColor, statusColor, statusLabel, roleColor, DRAFT_ICON, DRAFT_TEXT } from '../lib/theme';
import type { Dir } from '../lib/layout';
import { useStore } from '../store';
import { moduleOrigin } from '../lib/origin';
import { OriginBadge } from '../ui/bits';

export interface FNodeData extends Record<string, unknown> {
  node: NodeView;
  w: number;
  h: number;
  dir: Dir;
  review: Review;
  drill: boolean;
  drillBlocked?: boolean;
  layer?: string; // for module nodes: target module layer
  kindLabel?: string; // for module nodes: target module kind
  children?: number;
  openQ?: boolean; // work items with an open question
  workStatus?: string;
  owner?: string;
  itemId?: string;
  locked?: boolean;
  hot?: boolean;
  /** draft state of this block (§3.2) */
  draft?: DraftMark;
  /** open feedback items on this block */
  feedback?: number;
  /** authored facet: links can be drawn from this block */
  editable?: boolean;
}
export type FNode = Node<FNodeData, 'facet'>;

const clamp = (n: number) => ({ WebkitLineClamp: n, display: '-webkit-box', WebkitBoxOrient: 'vertical' as const, overflow: 'hidden' });

function Handles({ dir, editable }: { dir: Dir; editable?: boolean }) {
  const t = dir === 'RIGHT' ? Position.Left : Position.Top;
  const s = dir === 'RIGHT' ? Position.Right : Position.Bottom;
  const cls = editable ? 'fx-handle fx-handle-edit' : 'fx-handle';
  return (
    <>
      <Handle type="target" position={t} className={cls} isConnectable={!!editable} />
      <Handle type="source" position={s} className={cls} isConnectable={!!editable} />
    </>
  );
}

/** DIA-10: a block's state as colour + icon, never a button. Explained by the legend. */

export function Marks({ review, feedback, draft }: { review: Review; feedback?: number; draft?: DraftMark }) {
  const D = draft ? DRAFT_ICON[draft] : null;
  if (!D && !feedback && review === 'n/a') return null;
  return (
    <span className="fx-marks">
      {D && draft && (
        <span className={`fx-mark fx-mark-draft fx-mark-draft-${draft}`} title={`${DRAFT_TEXT[draft]} — waiting for an agent`} data-mark={`draft-${draft}`}>
          <D size={10} strokeWidth={2.6} />
        </span>
      )}
      {!!feedback && (
        <span className="fx-mark fx-mark-fb" title={`${feedback} open feedback`} data-mark="feedback" data-testid="fb-count">
          <MessageSquare size={10} strokeWidth={2.4} />{feedback}
        </span>
      )}
      {review === 'changed' && <span className="fx-badge fx-badge-changed" data-mark="changed" title="Changed since it was last approved"><Eye size={10} strokeWidth={2.6} />changed</span>}
      {review === 'new' && <span className="fx-badge fx-badge-new" data-mark="new" title="Never approved"><Sparkles size={10} strokeWidth={2.6} />new</span>}
      {review === 'approved' && <span className="fx-mark fx-mark-ok" data-mark="approved" title="Approved"><Check size={10} strokeWidth={3} /></span>}
    </span>
  );
}

function TestIcon({ result }: { result?: string }) {
  const c = statusColor(result);
  const cls = 'shrink-0';
  if (result === 'pass') return <Check size={13} strokeWidth={2.6} color={c} className={cls} />;
  if (result === 'fail') return <X size={13} strokeWidth={2.6} color={c} className={cls} />;
  if (result === 'stale') return <Clock size={12.5} strokeWidth={2.2} color={c} className={cls} />;
  return <Minus size={13} strokeWidth={2.4} color={c} className={cls} />;
}

/** DIA-11: a block drawn as an SVG shape (kind default or `style.shape`), with an optional icon and accent. */
function ShapeBody({ d, look }: { d: FNodeData; look: Look & { shape: Shape } }) {
  const n = d.node;
  const L = n.label || n.id;
  const p = shapePad(look.shape);
  const { d: path, extra } = shapePath(look.shape, d.w, d.h);
  const robot = n.tags?.includes('robot') || /\b(agent|llm|bot|ai)\b/i.test(L);
  const I = look.icon === undefined ? (look.shape === 'actor' ? (robot ? Bot : User) : null) : look.icon;
  const note = n.kind === 'note' && !n.style;
  return (
    <div className="relative flex h-full w-full items-center justify-center" style={{ padding: `${p.top}px ${p.x}px ${p.bottom}px` }}>
      <svg className="absolute inset-0 overflow-visible" width={d.w} height={d.h} aria-hidden>
        <path className={`fx-decision-shape fx-shape fx-shape-${look.shape}`} d={path} />
        {extra && <path className="fx-shape-extra" d={extra} />}
      </svg>
      <span className="relative flex min-w-0 items-center gap-1.5">
        {I && <I size={13} className="shrink-0" style={{ color: look.accent ?? '#9fb0a6' }} />}
        <span className={`fx-label ${I ? '' : 'text-center'} ${note ? 'font-normal italic text-mute' : ''}`} style={clamp(3)}>{L}</span>
      </span>
    </div>
  );
}

/** DIA-14: the rows of a system card (SPEC §3.1 `system` data). */
interface SysData { kind?: string; layer?: string; version?: string; repo?: boolean; provides?: string[]; requires?: string[]; implements?: string[]; tests?: { pass: number; total: number } }
export function systemData(n: NodeView): SysData | null {
  const d = n.data as SysData | undefined;
  return d && Array.isArray(d.provides) && Array.isArray(d.requires) && d.tests ? d : null;
}
const short = (ref: string) => ref.split('#').pop() ?? ref;
export function cardRows(s: SysData): { k: string; icon: string; text: string; c?: string }[] {
  const rows: { k: string; icon: string; text: string; c?: string }[] = [];
  const prov = [...(s.provides ?? []), ...(s.implements ?? []).map(short)];
  if (prov.length) rows.push({ k: 'provides', icon: '⇥', text: prov.join(', ') });
  if (s.requires?.length) rows.push({ k: 'requires', icon: '⇤', text: s.requires.map(short).join(', ') });
  if (s.tests?.total) rows.push({ k: 'tests', icon: s.tests.pass === s.tests.total ? '✓' : '◐', text: `${s.tests.pass}/${s.tests.total} tests pass`, c: s.tests.pass === s.tests.total ? '#a3e635' : '#f2b450' });
  return rows;
}
function CardRows({ rows }: { rows: ReturnType<typeof cardRows> }) {
  if (!rows.length) return null;
  return (
    <div className="mt-1.5 space-y-0" data-testid="card-rows">
      {rows.map((r) => (
        <div key={r.k} className="flex h-4 items-center gap-1.5 text-[11px] leading-4" data-row={r.k}>
          <span className="w-3 shrink-0 text-center" style={{ color: r.c ?? '#7cc8b4' }}>{r.icon}</span>
          <span className="min-w-0 truncate font-mono text-fg/75" title={r.text}>{r.text}</span>
        </div>
      ))}
    </div>
  );
}

function Body({ d }: { d: FNodeData }) {
  const n = d.node;
  const k = kindOf(n);
  const L = n.label || n.id;
  const look = lookOf(n);
  if (look.shape) return <ShapeBody d={d} look={look as Look & { shape: Shape }} />;
  switch (k) {
    case 'module': {
      const lc = layerColor(d.layer);
      const sys = systemData(n);
      return (
        <div className="fx-card fx-module h-full" style={{ ['--layer' as string]: lc }}>
          <div className="fx-module-bar" />
          <div className="pl-[14px] pr-3 pt-[14px] pb-3 h-full flex flex-col">
            <div className="flex items-start gap-1.5">
              <div className="min-w-0 flex-1 text-[13px] leading-[18px] font-semibold text-fg [overflow-wrap:anywhere]" style={clamp(2)} title={L}>
                {L}
              </div>
              {sys?.version && <span className="shrink-0 rounded bg-white/[0.06] px-1 font-mono text-[10.5px] leading-4 text-mute" data-row="version">v{sys.version}</span>}
            </div>
            {sys && <CardRows rows={cardRows(sys)} />}
            <div className="mt-auto flex items-center gap-2 h-5 text-2xs text-mute">
              {d.kindLabel && <span className="fx-chip">{d.kindLabel}</span>}
              {n.status && n.status !== 'none' && (
                <span className="inline-flex items-center gap-1 min-w-0">
                  <span className="fx-dot" style={{ background: statusColor(n.status) }} />
                  <span className="truncate">{statusLabel(n.status)}</span>
                </span>
              )}
              <span className="ml-auto inline-flex items-center gap-1 text-dim">
                {!!d.children && (
                  <span className="inline-flex items-center gap-0.5" title={`${d.children} sub-modules`}>
                    <Layers size={11} /> {d.children}
                  </span>
                )}
                {d.drill && <ChevronRight size={14} className="text-mute" />}
              </span>
            </div>
          </div>
        </div>
      );
    }
    case 'start':
    case 'end':
      return (
        <div className={`fx-pill h-full ${k === 'end' ? 'fx-end' : 'fx-start'}`}>
          {k === 'start' ? <Play size={10} fill="currentColor" className="shrink-0 text-[#a3e635]" /> : <Square size={9} fill="currentColor" className="shrink-0 text-mute" />}
          <span className="fx-label text-center" style={clamp(2)}>{L}</span>
        </div>
      );
    case 'task':
      return (
        <div className="fx-card h-full flex items-start gap-2 px-3 py-[10px]">
          <Clock size={14} className="shrink-0 mt-[2px] text-[#7cc8b4]" />
          <span className="fx-label" style={clamp(3)}>{L}</span>
        </div>
      );
    case 'event':
      return (
        <div className="fx-event h-full flex items-center gap-1.5 px-2.5">
          <Radio size={12} className="shrink-0 text-mute" />
          <span className="text-xs font-medium text-fg/90 [overflow-wrap:anywhere]" style={clamp(2)}>{L}</span>
        </div>
      );
    case 'state': {
      const initial = n.tags?.includes('initial');
      return (
        <div className={`fx-state h-full flex items-center justify-center px-[18px] ${initial ? 'fx-state-initial' : ''}`}>
          <span className="fx-label text-center" style={clamp(3)}>{L}</span>
        </div>
      );
    }
    case 'interface': {
      const unresolved = n.tags?.includes('unresolved');
      return (
        <div className={`fx-iface h-full flex items-center gap-2 px-3 ${unresolved ? 'fx-unresolved' : ''}`}>
          <Plug size={13} className="shrink-0 text-[#5eead4]" />
          <span className="font-mono text-xs text-fg [overflow-wrap:anywhere]" style={clamp(2)}>{L}</span>
        </div>
      );
    }
    case 'requirement':
    case 'test': {
      const did = typeof n.data?.id === 'string' ? (n.data.id as string) : undefined;
      const { id, rest } = splitIdLabel(L, did);
      return (
        <div className={`fx-card h-full px-[14px] py-3 ${k === 'requirement' ? 'fx-req' : 'fx-test'}`}>
          <div className="flex items-center gap-1.5 h-4">
            {k === 'test' ? <TestIcon result={n.status} /> : <Tag size={11} className="shrink-0 text-[#d8c79a]" />}
            {id ? <span className="font-mono text-[11px] text-mute truncate">{id}</span> : <span className="text-2xs text-dim">{k}</span>}
            {k === 'test' && n.status && <span className="ml-auto text-2xs" style={{ color: statusColor(n.status) }}>{statusLabel(n.status)}</span>}
          </div>
          {rest && (
            <div className="fx-label mt-[3px]" style={clamp(2)} title={rest}>{rest}</div>
          )}
        </div>
      );
    }
    case 'artifact': {
      const role = typeof n.data?.role === 'string' ? (n.data.role as string) : undefined;
      const shown = middleEllipsis(L, F_MONO, d.w - 24 - 20);
      return (
        <div className="fx-card h-full px-3 py-[10px] flex flex-col justify-center">
          <div className="flex items-center gap-2 h-4">
            <FileText size={13} className="shrink-0 text-mute" />
            <span className="font-mono text-xs text-fg whitespace-nowrap overflow-hidden" title={L}>{shown}</span>
          </div>
          {role && !n.group && (
            <div className="mt-1 ml-[21px] text-2xs flex items-center gap-1.5 text-dim">
              <span className="fx-dot" style={{ background: roleColor(role) }} />
              {role}
            </div>
          )}
        </div>
      );
    }
    case 'tool':
      return (
        <div className="fx-card fx-tool h-full flex items-start gap-2 px-3 py-[10px]">
          <Terminal size={13} className="shrink-0 mt-[2px] text-mute" />
          <span className="font-mono text-xs text-fg/90 leading-4 [overflow-wrap:anywhere]" style={clamp(3)}>{L}</span>
        </div>
      );
    case 'actor': {
      const robot = n.tags?.includes('robot') || /\b(agent|llm|bot|ai)\b/i.test(L);
      const I = robot ? Bot : User;
      return (
        <div className="fx-actor h-full flex items-center gap-2 px-3">
          <span className="fx-actor-ico"><I size={13} /></span>
          <span className="fx-label" style={clamp(2)}>{L}</span>
        </div>
      );
    }
    case 'workitem':
      return (
        <div className="fx-card h-full px-[14px] py-3 flex flex-col">
          <div className="flex items-center gap-2 h-5">
            <span className="font-mono text-[11px] text-mute">{d.itemId}</span>
            {d.openQ && (
              <span className="inline-flex items-center gap-1 text-2xs text-[#f2b450]" title="Open question">
                <MessageCircleQuestion size={12} />
              </span>
            )}
            {d.workStatus && (
              <span className="ml-auto fx-status-chip" style={{ ['--sc' as string]: statusColor(d.workStatus) }}>
                {statusLabel(d.workStatus)}
              </span>
            )}
          </div>
          <div className="fx-label mt-1.5" style={clamp(2)} title={L}>{L}</div>
          <div className="mt-auto text-2xs text-dim truncate h-4 leading-4">{d.owner}</div>
        </div>
      );
    case 'release': {
      const { id, rest } = splitIdLabel(L);
      return (
        <div className="fx-card fx-release h-full px-[14px] py-3 flex flex-col">
          <div className="flex items-center gap-2 h-5">
            <span className="font-mono text-[11px] text-mute">{id}</span>
            {d.locked && <Lock size={11} className="text-mute" />}
            {n.status && (
              <span className="ml-auto fx-status-chip" style={{ ['--sc' as string]: statusColor(n.status) }}>
                {statusLabel(n.status)}
              </span>
            )}
          </div>
          <div className="mt-1.5 text-[13px] leading-[18px] font-semibold text-fg" style={clamp(2)}>{rest || L}</div>
        </div>
      );
    }
    default:
      return (
        <div className="fx-card h-full flex items-center px-[14px]">
          <span className="fx-label" style={clamp(3)}>{L}</span>
        </div>
      );
  }
}

export const FacetNode = memo(function FacetNode({ data, selected }: NodeProps<FNode>) {
  const k = kindOf(data.node);
  const rv = data.review;
  const look = lookOf(data.node);
  return (
    <div
      className={`fx-node fx-k-${k} ${look.shape ? 'fx-svg' : ''} ${selected ? 'is-selected' : ''} ${rv === 'changed' ? 'is-changed' : ''} ${rv === 'new' ? 'is-new' : ''} ${data.hot ? 'is-hot' : ''} ${data.draft ? `is-draft is-draft-${data.draft}` : ''}`}
      style={{ width: data.w, height: data.h, ...(look.accent ? { ['--acc' as string]: look.accent } : {}) }}
      data-accent={look.accent ? '1' : undefined}
      data-node-id={data.node.id}
      data-kind={k}
      data-shape={look.shape}
      data-review={rv}
      data-draft={data.draft}
      data-feedback={data.feedback || undefined}
    >
      <Handles dir={data.dir} editable={data.editable && data.draft !== 'removed'} />
      <Body d={data} />
      {data.drill && k !== 'module' && (
        <span className="fx-drill" title="Opens a module">
          <ArrowUpRight size={11} />
        </span>
      )}
      <Marks review={rv} feedback={data.feedback} draft={data.draft} />
    </div>
  );
});

export interface GNodeData extends Record<string, unknown> {
  node: NodeView;
  w: number;
  h: number;
  dir: Dir;
  review: Review;
  feedback?: number;
  draft?: DraftMark;
}
export type GNode = Node<GNodeData, 'fgroup'>;

export const GroupNode = memo(function GroupNode({ data, selected }: NodeProps<GNode>) {
  const n = data.node;
  return (
    <div
      className={`fx-group ${selected ? 'is-selected' : ''} ${data.review === 'changed' ? 'is-changed' : ''} ${data.review === 'new' ? 'is-new' : ''} ${data.draft ? `is-draft is-draft-${data.draft}` : ''}`}
      style={{ width: data.w, height: data.h }}
      data-node-id={n.id}
      data-kind="group"
      data-review={data.review}
    >
      <Handles dir={data.dir} />
      <div className="fx-group-label">
        {n.status && <span className="fx-dot" style={{ background: statusColor(n.status) }} />}
        <span className="truncate">{n.label}</span>
        {(() => {
          const sys = systemData(n);
          return sys ? (
            <>
              {sys.kind && !sys.repo && <span className="fx-chip !h-4 !text-[10px] normal-case tracking-normal">{sys.kind}</span>}
              {sys.version && <span className="font-mono text-[10px] normal-case tracking-normal text-mute" data-row="version">v{sys.version}</span>}
              {sys.repo && <span className="normal-case tracking-normal"><GroupOrigin module={n.module} /></span>}
              {n.module && <ChevronRight size={12} className="ml-auto shrink-0 text-dim" />}
            </>
          ) : null;
        })()}
      </div>
      <Marks review={data.review === 'approved' ? 'n/a' : data.review} feedback={data.feedback} draft={data.draft} />
    </div>
  );
});

export const nodeTypes = { facet: FacetNode, fgroup: GroupNode };

/** DIA-18 on the canvas: a repo container says whether it is the dev kit or content. */
function GroupOrigin({ module }: { module?: string }) {
  const ix = useStore((s) => s.ix);
  return ix ? <OriginBadge o={moduleOrigin(ix, module)} /> : null;
}
