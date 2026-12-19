import { useEffect, useRef } from 'react';
import { AnimatePresence, motion, useDragControls, type PanInfo } from 'framer-motion';
import { X } from 'lucide-react';
import { useStore } from '../store';
import { InspectorContent } from './inspector';
import { IconButton } from './bits';
import { SHEET_FULL, SHEET_MID } from '../lib/theme';
import { useReducedMotion } from '../lib/hooks';

export function SidePanel() {
  const selected = useStore((s) => s.selected);
  const module = useStore((s) => s.module);
  const select = useStore((s) => s.select);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.scrollTo({ top: 0 });
  }, [selected, module]);
  return (
    <aside className="relative h-full w-[340px] shrink-0 border-l border-line bg-[#0e1311] xl:w-[372px]" aria-label="Inspector" data-testid="inspector">
      {selected && (
        <div className="absolute right-2 top-2 z-10">
          <IconButton label="Close (Esc)" onClick={() => select(null)}><X size={15} /></IconButton>
        </div>
      )}
      <div ref={ref} className="h-full overflow-y-auto pb-10">
        <InspectorContent />
      </div>
    </aside>
  );
}

/** Phone: bottom sheet with drag handle, snaps at ~46% and ~90%, swipe down to close. */
export function BottomSheet() {
  const selected = useStore((s) => s.selected);
  const info = useStore((s) => s.info);
  const snap = useStore((s) => s.sheet);
  const set = useStore((s) => s.set);
  const select = useStore((s) => s.select);
  const controls = useDragControls();
  const dragged = useRef(false);
  const reduced = useReducedMotion();
  const open = !!selected || info;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const fullH = Math.round(vh * SHEET_FULL);
  const midY = Math.round(vh * (SHEET_FULL - SHEET_MID)); // translateY at the mid snap
  const y = snap === 'full' ? 0 : midY;
  const visible = snap === 'full' ? fullH : fullH - midY;
  const close = () => {
    if (info) set({ info: false });
    select(null);
    set({ sheet: 'mid' });
  };
  const onEnd = (_: unknown, i: PanInfo) => {
    const cur = y + i.offset.y;
    const v = i.velocity.y;
    if (cur > midY + 90 || (v > 700 && snap === 'mid')) return close();
    if (v < -500 || cur < midY / 2) return set({ sheet: 'full' });
    if (v > 500 || cur > midY / 2) return set({ sheet: 'mid' });
  };
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="sheet"
          className="fixed inset-x-0 bottom-0 z-40 flex flex-col rounded-t-[18px] border-t border-line2 bg-s1 shadow-[0_-12px_40px_rgba(0,0,0,0.55)]"
          style={{ height: fullH }}
          initial={{ y: fullH }}
          animate={{ y }}
          exit={{ y: fullH }}
          transition={reduced ? { duration: 0 } : { type: 'spring', damping: 34, stiffness: 380, mass: 0.8 }}
          drag="y"
          dragListener={false}
          dragControls={controls}
          dragConstraints={{ top: 0, bottom: fullH }}
          dragElastic={{ top: 0.04, bottom: 0.3 }}
          onDragStart={() => { dragged.current = true; }}
          onDragEnd={(e, i) => { onEnd(e, i); setTimeout(() => { dragged.current = false; }, 50); }}
          data-testid="sheet"
          role="dialog"
          aria-label="Inspector"
        >
          <div
            className="flex h-10 shrink-0 cursor-grab touch-none items-center justify-center"
            onPointerDown={(e) => controls.start(e)}
            onClick={() => { if (!dragged.current) set({ sheet: snap === 'full' ? 'mid' : 'full' }); }}
            data-testid="sheet-handle"
          >
            <span className="h-1 w-10 rounded-full bg-white/20" />
          </div>
          <div className="absolute right-1.5 top-1.5">
            <IconButton label="Close" onClick={close}><X size={17} /></IconButton>
          </div>
          <div className="min-h-0 overflow-y-auto overscroll-contain pb-[calc(24px+env(safe-area-inset-bottom))]" style={{ height: visible - 40 }}>
            <InspectorContent />
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function Toast() {
  const t = useStore((s) => s.toast);
  return (
    <div className="pointer-events-none fixed inset-x-0 top-14 z-[80] flex justify-center px-4">
      <AnimatePresence>
        {t && (
          <motion.div
            key={t.id}
            initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.16 }}
            className="rounded-full border border-line2 bg-s3 px-3.5 py-1.5 text-xs text-fg shadow-pop"
            data-testid="toast"
            role="status"
          >
            <span className={`mr-1.5 inline-block h-1.5 w-1.5 rounded-full align-middle ${t.tone === 'err' ? 'bg-[#e0736b]' : t.tone === 'warn' ? 'bg-[#e39a4f]' : 'bg-[#a3e635]'}`} />
            {t.text}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
