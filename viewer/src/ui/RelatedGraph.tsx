// WI-0075, DOC-16: the local graph of a doc, drawn as plain SVG so it works in the static package. The current
// doc sits in the centre, neighbours on an ellipse around it; dev kit nodes are teal, content nodes pale (DIA-18).
import { useMemo } from 'react';
import { useStore } from '../store';
import { docGraph, type GNode } from '../lib/docgraph';
import { ORIGIN } from '../lib/origin';
import type { DocsLeaf } from '../types';

const W = 280, H = 200;
const ORDER: GNode['kind'][] = ['parent', 'layer', 'uses', 'usedBy', 'links', 'linkedBy', 'sibling'];
const cut = (s: string) => (s.length > 15 ? s.slice(0, 14) + '…' : s);

export function RelatedGraph({ modId, leaf, onOpen, className = '' }: {
  modId: string; leaf?: DocsLeaf; onOpen: (to: NonNullable<GNode['open']>) => void; className?: string;
}) {
  const ix = useStore((s) => s.ix)!;
  const nodes = useMemo(() => docGraph(ix, modId, leaf), [ix, modId, leaf]);
  const [centre, ...rest] = nodes;
  rest.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
  const pos = (i: number) => { const a = -Math.PI / 2 + (2 * Math.PI * i) / rest.length; return { x: W / 2 + 108 * Math.cos(a), y: H / 2 + 74 * Math.sin(a) }; };
  const col = (n: GNode) => n.color ?? (n.origin && n.origin !== 'workspace' ? ORIGIN[n.origin].c : '#93a299');
  const draw = (n: GNode, x: number, y: number, big = false) => {
    const go = n.open;
    return (
      <g key={n.id} transform={`translate(${x} ${y})`} data-testid="related-node" data-kind={n.kind} data-origin={n.origin ?? ''} data-label={n.label}
        className={go ? 'cursor-pointer' : ''} onClick={go ? () => onOpen(go) : undefined} role={go ? 'button' : undefined} aria-label={`${n.kind}: ${n.label}`}>
        <title>{`${n.kind}: ${n.label}`}</title>
        <circle r={big ? 9 : 5.5} fill={col(n)} fillOpacity={n.kind === 'layer' ? 0.25 : 1} stroke={col(n)} strokeDasharray={n.kind === 'layer' ? '2 2' : undefined} />
        <text y={big ? 20 : 14} textAnchor="middle" fontSize={9} fill="#e6ece8" fontWeight={big ? 600 : 400}>{cut(n.label)}</text>
      </g>
    );
  };
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={`block h-auto w-full ${className}`} data-testid="related-graph" data-nodes={nodes.length} role="group" aria-label="Related docs and modules">
      {rest.map((n, i) => { const p = pos(i); return <line key={n.id} x1={W / 2} y1={H / 2} x2={p.x} y2={p.y} stroke="#93a299" strokeOpacity={0.35} />; })}
      {rest.map((n, i) => { const p = pos(i); return draw(n, p.x, p.y); })}
      {centre && draw(centre, W / 2, H / 2, true)}
    </svg>
  );
}
