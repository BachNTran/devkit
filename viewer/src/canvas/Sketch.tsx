// DIA-12: draw and note on any view — sticky notes, boxes, ellipses, arrows and pen strokes over the
// blocks, in the draft colour. Saved as `marks` in the facet's draft (SPEC §3.2); an agent tidies them
// into the facet and its markdown through a work item. Marks live in canvas coordinates, so they pan
// and zoom with the diagram.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ViewportPortal, useReactFlow } from '@xyflow/react';
import { ArrowUpRight, Circle, MousePointer2, PenLine, Square, StickyNote } from 'lucide-react';
import { useStore, useCurrent, useDraft } from '../store';
import { moveMark, nextMarkId, removeMark, resizeMark, upsertMark } from '../lib/draft';
import { Md } from '../ui/bits';
import { useIsPhone } from '../lib/hooks';
import type { MarkType, SketchMark } from '../types';

const INK = '#d8c79a';
const SVG_HALF = 50_000; // canvas units either side of 0 that marks can sit in
const TOOLS: { id: 'select' | MarkType; label: string; icon: typeof StickyNote }[] = [
  { id: 'select', label: 'Select (Esc)', icon: MousePointer2 },
  { id: 'note', label: 'Sticky note', icon: StickyNote },
  { id: 'rect', label: 'Box', icon: Square },
  { id: 'ellipse', label: 'Ellipse', icon: Circle },
  { id: 'arrow', label: 'Arrow', icon: ArrowUpRight },
  { id: 'pen', label: 'Pen', icon: PenLine },
];

export function SketchTools() {
  const tool = useStore((s) => s.tool);
  const set = useStore((s) => s.set);
  const phone = useIsPhone();
  const [open, setOpen] = useState(false);
  // phones: one pen button that opens the tools, so the column does not cover the diagram
  if (phone && !open && tool === 'select')
    return (
      <button aria-label="Sketch tools" data-testid="sketch-open" onClick={() => setOpen(true)}
        className="absolute bottom-[calc(16px+env(safe-area-inset-bottom)+136px)] right-3 z-10 grid h-10 w-10 place-items-center rounded-[10px] border border-line bg-s1/90 text-mute shadow-pop backdrop-blur">
        <PenLine size={15} />
      </button>
    );
  return (
    <div role="toolbar" aria-label="Sketch" data-testid="sketch-tools"
      className={`absolute z-10 flex flex-col overflow-hidden rounded-[10px] border border-line bg-s1/90 shadow-pop backdrop-blur ${phone ? 'bottom-[calc(16px+env(safe-area-inset-bottom)+136px)] right-3' : 'bottom-[152px] left-3'}`}>
      {TOOLS.map(({ id, label, icon: I }, i) => (
        <button key={id} aria-label={label} title={label} aria-pressed={tool === id} data-testid={`tool-${id}`}
          onClick={() => { set({ tool: id, menu: null }); if (id === 'select') setOpen(false); }}
          className={`grid place-items-center transition-colors ${phone ? 'h-10 w-10' : 'h-8 w-8'} ${i ? 'border-t border-line' : ''} ${tool === id ? 'bg-[#d8c79a]/15 text-[#d8c79a]' : 'text-mute hover:bg-white/[0.05] hover:text-fg'}`}>
          <I size={14} />
        </button>
      ))}
    </div>
  );
}

function arrowHead(x1: number, y1: number, x2: number, y2: number) {
  const a = Math.atan2(y2 - y1, x2 - x1), s = 10;
  const p = (da: number) => `${x2 - s * Math.cos(a - da)},${y2 - s * Math.sin(a - da)}`;
  return `${p(0.45)} ${x2},${y2} ${p(-0.45)}`;
}

function MarkShape({ m, preview, selected, onMenu, onOpen, onGrab }: {
  m: SketchMark; preview?: boolean; selected?: boolean; onMenu?: (e: React.MouseEvent) => void; onOpen?: () => void;
  onGrab?: (e: React.PointerEvent) => void;
}) {
  // a wide transparent stroke under the visible one makes thin lines easy to grab; the inside stays clickable
  const common = {
    stroke: INK, strokeWidth: selected ? 2.2 : 1.6, fill: 'none', strokeDasharray: preview ? '4 3' : undefined,
    style: { pointerEvents: 'none' } as React.CSSProperties,
  };
  const hit = preview ? null : {
    stroke: 'transparent', strokeWidth: 12, fill: 'none', className: 'nopan nodrag',
    style: { pointerEvents: 'stroke', cursor: 'move' } as React.CSSProperties,
    onContextMenu: onMenu, onPointerDown: onGrab, onDoubleClick: onOpen, 'data-mark-id': m.id, 'data-mark-type': m.type,
  };
  const both = (el: (p: Record<string, unknown>) => React.ReactNode) => <g>{hit && el(hit)}{el(common)}</g>;
  switch (m.type) {
    case 'rect': return both((p) => <rect x={m.x} y={m.y} width={m.w ?? 0} height={m.h ?? 0} rx={6} {...p} />);
    case 'ellipse': return both((p) => <ellipse cx={m.x + (m.w ?? 0) / 2} cy={m.y + (m.h ?? 0) / 2} rx={(m.w ?? 0) / 2} ry={(m.h ?? 0) / 2} {...p} />);
    case 'arrow': return both((p) => (
      <g {...p}>
        <line x1={m.x} y1={m.y} x2={m.x2 ?? m.x} y2={m.y2 ?? m.y} />
        <polyline points={arrowHead(m.x, m.y, m.x2 ?? m.x, m.y2 ?? m.y)} />
      </g>
    ));
    case 'pen': return both((p) => <polyline points={(m.points ?? []).map((q) => q.join(',')).join(' ')} strokeLinecap="round" strokeLinejoin="round" {...p} />);
    default: return null;
  }
}

/** Where a mark's handles sit: a corner for boxes, ellipses and notes; both ends for an arrow; none for a pen stroke. */
function handles(m: SketchMark): { mode: 'se' | 'start' | 'end'; x: number; y: number }[] {
  if (m.type === 'arrow') return [{ mode: 'start', x: m.x, y: m.y }, { mode: 'end', x: m.x2 ?? m.x, y: m.y2 ?? m.y }];
  if (m.type === 'pen') return [];
  return [{ mode: 'se', x: m.x + (m.w ?? (m.type === 'note' ? 170 : 0)), y: m.y + (m.h ?? (m.type === 'note' ? 96 : 0)) }];
}

/** Marks drawn over the diagram (in flow coordinates), plus the drawing surface when a tool is on. */
export function SketchLayer() {
  const { mod, facet } = useCurrent();
  const draft = useDraft(mod?.id, facet);
  const tool = useStore((s) => s.tool);
  const set = useStore((s) => s.set);
  const rf = useReactFlow();
  const [live, setLive] = useState<SketchMark | null>(null);
  const start = useRef<{ x: number; y: number; sx: number; sy: number } | null>(null);
  // select tool: pick a mark, drag it to move, drag a handle to resize (an arrow by its ends)
  const [sel, setSel] = useState<string | null>(null);
  const [preview, setPreview] = useState<SketchMark | null>(null);
  const markRef = useRef<{ marks: SketchMark[]; sel: string | null }>({ marks: [], sel: null });

  const commit = useCallback((m: SketchMark, openNote = false) => {
    const s = useStore.getState();
    if (!mod || !facet) return;
    const d = s.changeDraft(mod.id, facet, (cur) => upsertMark(cur, m), { marks: true });
    s.set({ tool: 'select' });
    if (d && openNote) s.set({ dialog: { kind: 'note', module: mod.id, facet: facet.id, mark: m.id } });
  }, [mod, facet]);

  const marks = draft?.marks ?? [];
  markRef.current = { marks, sel };
  // Delete removes the picked mark, Esc lets it go; a press anywhere else lets it go too
  useEffect(() => {
    if (!sel) return;
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault(); e.stopPropagation();
        const s = useStore.getState();
        if (mod && facet) s.changeDraft(mod.id, facet, (d) => removeMark(d, sel), { marks: true });
        setSel(null);
      } else if (e.key === 'Escape') { e.stopPropagation(); setSel(null); }
    };
    const away = (e: PointerEvent) => { if (!(e.target as Element).closest?.('[data-mark-id], [data-mark-handle]')) setSel(null); };
    window.addEventListener('keydown', key, true);
    window.addEventListener('pointerdown', away, true);
    return () => { window.removeEventListener('keydown', key, true); window.removeEventListener('pointerdown', away, true); };
  }, [sel, mod, facet]);

  const grab = (m: SketchMark, mode: 'move' | 'se' | 'start' | 'end') => (e: React.PointerEvent) => {
    if (e.button !== 0 || tool !== 'select') return;
    e.preventDefault();
    e.stopPropagation();
    useStore.getState().select(null);
    setSel(m.id);
    const p0 = rf.screenToFlowPosition({ x: e.clientX, y: e.clientY });
    const sx = e.clientX, sy = e.clientY;
    let cur: SketchMark | null = null;
    const mv = (ev: PointerEvent) => {
      if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 3) return;
      const p = rf.screenToFlowPosition({ x: ev.clientX, y: ev.clientY });
      cur = mode === 'move' ? moveMark(m, p.x - p0.x, p.y - p0.y) : resizeMark(m, mode, p);
      setPreview(cur);
    };
    const end = () => {
      window.removeEventListener('pointermove', mv);
      window.removeEventListener('pointerup', end);
      setPreview(null);
      if (cur && mod && facet) { const c = cur; useStore.getState().changeDraft(mod.id, facet, (d) => upsertMark(d, c), { marks: true }); }
    };
    window.addEventListener('pointermove', mv);
    window.addEventListener('pointerup', end);
  };

  if (!mod || !facet) return null;
  const shown = marks.map((m) => (preview && preview.id === m.id ? preview : m));
  const picked = shown.find((m) => m.id === sel);
  const at = (e: React.PointerEvent) => rf.screenToFlowPosition({ x: e.clientX, y: e.clientY });
  const fresh = (): string => nextMarkId({ devkit: 1, facet: facet.id, nodes: [], edges: [], marks: [...marks, ...(live ? [live] : [])] });

  const down = (e: React.PointerEvent) => {
    if (tool === 'select') return;
    e.preventDefault();
    (e.target as Element).setPointerCapture?.(e.pointerId);
    const p = at(e);
    start.current = { x: p.x, y: p.y, sx: e.clientX, sy: e.clientY };
    const id = fresh();
    if (tool === 'pen') setLive({ op: 'add', id, type: 'pen', x: p.x, y: p.y, points: [[p.x, p.y]] });
    else if (tool !== 'note') setLive({ op: 'add', id, type: tool, x: p.x, y: p.y, w: 0, h: 0, x2: p.x, y2: p.y });
  };
  const move = (e: React.PointerEvent) => {
    const s0 = start.current;
    if (!s0 || !live) return;
    const p = at(e);
    if (live.type === 'pen') setLive({ ...live, points: [...(live.points ?? []), [p.x, p.y]] });
    else if (live.type === 'arrow') setLive({ ...live, x2: p.x, y2: p.y });
    else setLive({ ...live, x: Math.min(s0.x, p.x), y: Math.min(s0.y, p.y), w: Math.abs(p.x - s0.x), h: Math.abs(p.y - s0.y) });
  };
  const up = (e: React.PointerEvent) => {
    const s0 = start.current;
    start.current = null;
    if (!s0) return;
    const moved = Math.hypot(e.clientX - s0.sx, e.clientY - s0.sy);
    if (tool === 'note') {
      commit({ op: 'add', id: fresh(), type: 'note', x: s0.x - 85, y: s0.y - 30, w: 170, h: 96, text: '' }, true);
      return;
    }
    const m = live;
    setLive(null);
    if (!m || moved < 6) return; // a click is not a drawing
    if (m.type === 'arrow') commit({ op: 'add', id: m.id, type: 'arrow', x: m.x, y: m.y, x2: m.x2, y2: m.y2 });
    else if (m.type === 'pen') commit({ op: 'add', id: m.id, type: 'pen', x: m.x, y: m.y, points: m.points });
    else commit({ op: 'add', id: m.id, type: m.type, x: m.x, y: m.y, w: m.w, h: m.h });
  };
  const menu = (id: string) => (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    set({ menu: { x: e.clientX, y: e.clientY, on: 'mark', id } });
  };
  const openNote = (id: string) => set({ dialog: { kind: 'note', module: mod.id, facet: facet.id, mark: id } });

  return (
    <>
      <ViewportPortal>
        <div className="pointer-events-none absolute left-0 top-0" style={{ zIndex: 1001 }} data-testid="sketch-layer">
          {/* a large svg (not a 1 px one with overflow): strokes outside an svg's own box get no pointer events */}
          <svg className="absolute overflow-visible" style={{ left: -SVG_HALF, top: -SVG_HALF, pointerEvents: 'none' }} width={2 * SVG_HALF} height={2 * SVG_HALF} aria-hidden>
           <g transform={`translate(${SVG_HALF},${SVG_HALF})`}>
            {shown.filter((m) => m.type !== 'note').map((m) => (
              <MarkShape key={m.id} m={m} selected={m.id === sel} onMenu={menu(m.id)} onGrab={grab(m, 'move')} />
            ))}
            {live && <MarkShape m={live} preview />}
           </g>
          </svg>
          {shown.filter((m) => m.type === 'note').map((m) => (
            <div key={m.id} data-mark-id={m.id} data-mark-type="note" data-testid="sketch-note" data-selected={m.id === sel ? '1' : undefined}
              onContextMenu={menu(m.id)} onDoubleClick={() => openNote(m.id)} onPointerDown={grab(m, 'move')}
              className={`nopan nodrag pointer-events-auto absolute overflow-hidden rounded-md border border-dashed px-2 py-1.5 text-[12px] leading-[16px] text-fg/90 shadow-pop ${m.id === sel ? 'ring-1 ring-[#d8c79a]' : ''}`}
              style={{ left: m.x, top: m.y, width: m.w ?? 170, height: m.h ?? 96, borderColor: `${INK}aa`, background: '#2a2618f0', cursor: 'move' }}
              title="Sticky note (draft) — drag to move, double-click to edit, right-click for more">
              {/* notes take simple markdown: bold, italics, code, lists, links (shown, never followed) */}
              {m.text ? <Md src={m.text} className="fx-md-note" /> : <span className="italic text-dim">empty note</span>}
            </div>
          ))}
          {picked && tool === 'select' && handles(picked).map((h) => (
            <div key={h.mode} data-mark-handle={h.mode} data-testid={`mark-handle-${h.mode}`} onPointerDown={grab(picked, h.mode)}
              className="nopan nodrag pointer-events-auto absolute rounded-sm border border-[#d8c79a] bg-[#14120c]"
              style={{ left: h.x - 5, top: h.y - 5, width: 10, height: 10, cursor: h.mode === 'se' ? 'nwse-resize' : 'crosshair' }} />
          ))}
        </div>
      </ViewportPortal>
      {tool !== 'select' && (
        <div className="absolute inset-0 z-[9] cursor-crosshair touch-none" data-testid="sketch-surface"
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onContextMenu={(e) => { e.preventDefault(); set({ tool: 'select' }); }} />
      )}
    </>
  );
}
