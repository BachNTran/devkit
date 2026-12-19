// Framing the canvas: fit when readable, else frame the start of the flow; centre a node; keep the
// selected node above the phone sheet. Split out of Canvas.tsx (WI-0039).
import { useCallback, useEffect, useState } from 'react';
import { useReactFlow } from '@xyflow/react';
import { useStore } from '../store';
import { type Layout } from '../lib/layout';
import { SHEET_MID } from '../lib/theme';

/** Below these zooms text is too small to read; frame the start of the flow instead of fitting it all. */
export const READABLE = { phone: 0.62, desk: 0.7 };
const PAD = { phone: 20, desk: 40 };
export function fitZoom(L: Layout, w: number, h: number, phone: boolean) {
  const p = phone ? PAD.phone : PAD.desk;
  return Math.min((w - 2 * p) / Math.max(1, L.width), (h - 2 * p) / Math.max(1, L.height));
}

export function useFraming(a: {
  current: Layout | null; refresh?: boolean; size: { w: number; h: number }; isPhone: boolean; dur: number;
  wrap: React.RefObject<HTMLDivElement>; selected: string | null; fitNonce: number; focus: { node: string; nonce: number } | null;
  setReady: (v: boolean) => void;
}) {
  const { current, refresh, size, isPhone, dur, wrap, selected, fitNonce, focus, setReady } = a;
  const rf = useReactFlow();
  const [partial, setPartial] = useState(false);
  const frame = useCallback(
    (mode: 'auto' | 'all') => {
      if (!current || !size.w) return;
      const pad = isPhone ? PAD.phone : PAD.desk;
      const W = current.width;
      const H = current.height;
      const z = fitZoom(current, size.w, size.h, isPhone);
      const floor = isPhone ? READABLE.phone : READABLE.desk;
      // close enough to readable: just fit everything
      const fitsAll = z >= floor * 0.85;
      setPartial(mode !== 'all' && !fitsAll);
      if (mode === 'all' || fitsAll) {
        rf.fitView({ padding: isPhone ? 0.06 : 0.1, duration: dur, maxZoom: isPhone ? 1 : 1.1, minZoom: 0.08 });
        return;
      }
      // too big to read when fitted: show the start of the flow at a readable zoom,
      // centred across the first rank
      const zz = floor;
      const tops = [...current.nodes.values()].filter((n) => !n.parent);
      const down = current.dir === 'DOWN';
      const lead = Math.min(...tops.map((n) => (down ? n.y : n.x)));
      const first = tops.filter((n) => (down ? n.y : n.x) <= lead + 40);
      const c0 = Math.min(...first.map((n) => (down ? n.x : n.y)));
      const c1 = Math.max(...first.map((n) => (down ? n.x + n.w : n.y + n.h)));
      const mid = (c0 + c1) / 2;
      const clampC = (span: number, view: number, centre: number) =>
        span * zz <= view ? (view - span * zz) / 2 : Math.min(pad, Math.max(view - span * zz - pad, view / 2 - centre * zz));
      const x = down ? clampC(W, size.w, mid) : W * zz < size.w ? (size.w - W * zz) / 2 : pad;
      const y = down ? (H * zz < size.h ? (size.h - H * zz) / 2 : pad) : clampC(H, size.h, mid);
      rf.setViewport({ x, y, zoom: zz }, { duration: dur });
    },
    [current, size.w, size.h, isPhone, rf, dur],
  );

  useEffect(() => {
    if (!current) return;
    // a live model refresh of the same view: keep the viewport, the canvas never hides
    if (refresh) { setReady(true); return; }
    let r2 = 0;
    const r1 = requestAnimationFrame(() => {
      r2 = requestAnimationFrame(() => {
        frame('auto');
        setReady(true);
        const sel = useStore.getState().selected;
        if (sel) setTimeout(() => centreOn(sel, Math.max(rf.getZoom(), isPhone ? 0.8 : 0.9)), dur + 30);
      });
    });
    return () => {
      cancelAnimationFrame(r1);
      cancelAnimationFrame(r2);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current]);

  useEffect(() => {
    if (fitNonce) frame('all');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitNonce]);

  /** Centre a node; on phones keep it in the band above the bottom sheet. */
  const centreOn = useCallback(
    (id: string, zoomTo?: number) => {
      const inn = rf.getInternalNode(id);
      if (!inn || !wrap.current) return;
      const p = inn.internals.positionAbsolute;
      const box = wrap.current.querySelector(`.react-flow__node[data-id="${CSS.escape(id)}"]`)?.getBoundingClientRect();
      const w = inn.measured?.width || (box ? box.width / rf.getZoom() : 0);
      const h = inn.measured?.height || (box ? box.height / rf.getZoom() : 0);
      const zoom = zoomTo ?? rf.getZoom();
      const cx = p.x + w / 2;
      const cy = p.y + h / 2;
      let off = 0;
      if (isPhone) {
        const rect = wrap.current.getBoundingClientRect();
        const sheetTop = window.innerHeight * (1 - SHEET_MID);
        const visibleH = Math.max(80, sheetTop - rect.top);
        const target = visibleH / 2; // in canvas px from top
        off = (rect.height / 2 - target) / zoom;
      }
      rf.setCenter(cx, cy + off, { zoom, duration: dur });
    },
    [rf, isPhone, dur],
  );

  useEffect(() => {
    if (!focus) return;
    const z = Math.max(rf.getZoom(), isPhone ? 0.8 : 0.9);
    centreOn(focus.node, Math.min(z, 1.2));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus]);

  /** The drawn box of a node and the canvas box, in screen px (the internal node's measured size is not always set). */
  const boxes = useCallback((id: string) => {
    const el = wrap.current?.querySelector(`.react-flow__node[data-id="${CSS.escape(id)}"]`);
    return el && wrap.current ? { nb: el.getBoundingClientRect(), rect: wrap.current.getBoundingClientRect() } : null;
  }, [wrap]);

  // phone: keep the selected node visible above the sheet
  useEffect(() => {
    if (!isPhone || !selected) return;
    const b = boxes(selected);
    if (!b) return;
    const sheetTop = window.innerHeight * (1 - SHEET_MID);
    if (b.nb.bottom > sheetTop - 12 || b.nb.top < b.rect.top + 8 || b.nb.left < b.rect.left || b.nb.right > b.rect.right) centreOn(selected);
  }, [selected, isPhone, centreOn, boxes]);

  /** Desktop, after a click on a block: the smallest pan that brings the whole block into the canvas (not under the
   *  inspector); the rest of the diagram stays where it was. Next frame, so the click's own pointer handling is over. */
  const reveal = useCallback((id: string) => {
    if (isPhone) return;
    requestAnimationFrame(() => {
      const b = boxes(id);
      if (!b) return;
      const { nb, rect } = b;
      // clear of the sketch and zoom tools on the left and the hint bar at the bottom
      const m = 24, ml = 64, mb = 60;
      if (nb.width > rect.width - m - ml || nb.height > rect.height - m - mb) return centreOn(id);
      const dx = nb.right > rect.right - m ? rect.right - m - nb.right : nb.left < rect.left + ml ? rect.left + ml - nb.left : 0;
      const dy = nb.bottom > rect.bottom - mb ? rect.bottom - mb - nb.bottom : nb.top < rect.top + m ? rect.top + m - nb.top : 0;
      if (!dx && !dy) return;
      const vp = rf.getViewport();
      rf.setViewport({ x: vp.x + dx, y: vp.y + dy, zoom: vp.zoom }, { duration: dur });
    });
  }, [isPhone, boxes, centreOn, rf, dur]);

  return { frame, partial, reveal };
}
