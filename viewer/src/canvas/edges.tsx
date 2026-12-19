import { memo } from 'react';
import { BaseEdge, EdgeLabelRenderer, getSmoothStepPath, getBezierPath, type EdgeProps, type Edge } from '@xyflow/react';
import type { Pt } from '../lib/layout';
import { edgeStyle } from '../lib/theme';

export interface FEdgeData extends Record<string, unknown> {
  kind: string;
  label?: string;
  points?: Pt[];
  labelAt?: Pt;
  hot?: boolean;
  dim?: boolean;
  draft?: 'added' | 'edited' | 'removed';
  editable?: boolean;
}
export type FEdge = Edge<FEdgeData, 'facet'>;

/** Orthogonal polyline with rounded corners. */
function roundedPath(pts: Pt[], r = 8): string {
  if (pts.length < 2) return '';
  let d = `M${pts[0].x},${pts[0].y}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i - 1], c = pts[i], n = pts[i + 1];
    const l1 = Math.hypot(c.x - p.x, c.y - p.y);
    const l2 = Math.hypot(n.x - c.x, n.y - c.y);
    const rr = Math.min(r, l1 / 2, l2 / 2);
    const a = { x: c.x - ((c.x - p.x) / (l1 || 1)) * rr, y: c.y - ((c.y - p.y) / (l1 || 1)) * rr };
    const b = { x: c.x + ((n.x - c.x) / (l2 || 1)) * rr, y: c.y + ((n.y - c.y) / (l2 || 1)) * rr };
    d += ` L${a.x},${a.y} Q${c.x},${c.y} ${b.x},${b.y}`;
  }
  const last = pts[pts.length - 1];
  return d + ` L${last.x},${last.y}`;
}

/** Point on the polyline closest to `q` (labels sit ON the line, not beside it). */
function nearestOnPath(pts: Pt[], q: Pt): Pt {
  let best = pts[0];
  let bd = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const dx = b.x - a.x, dy = b.y - a.y;
    const len = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / len));
    const p = { x: a.x + t * dx, y: a.y + t * dy };
    const d = (p.x - q.x) ** 2 + (p.y - q.y) ** 2;
    if (d < bd) {
      bd = d;
      best = p;
    }
  }
  return best;
}

function longestMid(pts: Pt[]): Pt {
  let bi = 0, bl = -1;
  for (let i = 0; i < pts.length - 1; i++) {
    const l = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
    if (l > bl) { bl = l; bi = i; }
  }
  return { x: (pts[bi].x + pts[bi + 1].x) / 2, y: (pts[bi].y + pts[bi + 1].y) / 2 };
}

export const FacetEdge = memo(function FacetEdge(p: EdgeProps<FEdge>) {
  const d = p.data!;
  const st = edgeStyle(d.kind);
  let path: string;
  let lx: number, ly: number;
  if (d.points && d.points.length >= 2) {
    path = roundedPath(d.points);
    const at = d.labelAt ? nearestOnPath(d.points, d.labelAt) : longestMid(d.points);
    lx = at.x; ly = at.y;
  } else if (d.draft === 'added') {
    // a sketched link: a plain curve, so it reads as "not routed yet"
    [path, lx, ly] = getBezierPath({
      sourceX: p.sourceX, sourceY: p.sourceY, targetX: p.targetX, targetY: p.targetY,
      sourcePosition: p.sourcePosition, targetPosition: p.targetPosition,
    });
  } else {
    [path, lx, ly] = getSmoothStepPath({
      sourceX: p.sourceX, sourceY: p.sourceY, targetX: p.targetX, targetY: p.targetY,
      sourcePosition: p.sourcePosition, targetPosition: p.targetPosition, borderRadius: 8,
    });
  }
  const end = st.end === 'none' ? undefined : `url(#fx-m-${st.end}-${d.hot ? 'hot' : d.kind in MARKER_KINDS ? d.kind : 'flow'})`;
  return (
    <>
      <BaseEdge
        id={p.id}
        path={path}
        markerEnd={end}
        className={`fx-edge fx-e-${d.kind} ${d.hot ? 'is-hot' : ''} ${d.dim ? 'is-dim' : ''} ${d.draft === 'removed' ? 'fx-draft-edge-removed' : d.draft ? 'fx-draft-edge' : ''}`}
        style={{ stroke: d.hot ? 'var(--hot-edge)' : st.c, strokeWidth: d.hot ? st.w + 0.4 : st.w, strokeDasharray: d.hot ? '6 4' : st.dash, opacity: d.dim ? 0.28 : st.op ?? 1 }}
        interactionWidth={d.editable ? 14 : 0}
      />
      {d.label && (
        <EdgeLabelRenderer>
          <div
            className={`fx-elabel ${d.kind === 'event' ? 'fx-elabel-event' : ''} ${d.dim ? 'opacity-30' : ''}`}
            style={{ transform: `translate(-50%, -50%) translate(${lx}px, ${ly}px)` }}
          >
            {d.label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
});

const MARKER_KINDS: Record<string, true> = { flow: true, data: true, uses: true, provides: true, verifies: true, traces: true, event: true };

/** Marker defs: one per (shape, colour). Rendered once inside the canvas. */
export function EdgeMarkers() {
  const kinds = Object.keys(MARKER_KINDS);
  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden>
      <defs>
        {[...kinds, 'hot'].map((k) => {
          const c = k === 'hot' ? '#b5f5ea' : edgeStyle(k).c;
          return (
            <g key={k}>
              <marker id={`fx-m-arrow-${k}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M1,1.5 L9,5 L1,8.5 Z" fill={c} />
              </marker>
              <marker id={`fx-m-open-${k}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
                <path d="M1.5,1.5 L9,5 L1.5,8.5" fill="none" stroke={c} strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
              </marker>
              <marker id={`fx-m-circle-${k}`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7">
                <circle cx="5" cy="5" r="3.4" fill="#0b0f0d" stroke={c} strokeWidth="1.4" />
              </marker>
            </g>
          );
        })}
      </defs>
    </svg>
  );
}

export const edgeTypes = { facet: FacetEdge };
