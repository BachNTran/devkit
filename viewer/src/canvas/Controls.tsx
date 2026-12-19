// Zoom buttons and the empty-state card of the canvas.
import { useReactFlow } from '@xyflow/react';
import { Map as MapIcon, Maximize2, Minus, Plus, Shapes } from 'lucide-react';

export function Zoom({ onFit, phone, map }: { onFit: () => void; phone: boolean; map?: { on: boolean; toggle: () => void } }) {
  const rf = useReactFlow();
  const btn = `grid place-items-center text-mute hover:text-fg hover:bg-white/[0.05] transition-colors ${phone ? 'h-10 w-10' : 'h-8 w-8'}`;
  return (
    <div className={`absolute z-10 flex flex-col rounded-[10px] border border-line bg-s1/90 backdrop-blur shadow-pop overflow-hidden ${phone ? 'right-3 bottom-[calc(16px+env(safe-area-inset-bottom))]' : 'left-3 bottom-3'}`}>
      <button className={btn} aria-label="Zoom in" onClick={() => rf.zoomIn({ duration: 160 })}><Plus size={15} /></button>
      <div className="h-px bg-line" />
      <button className={btn} aria-label="Zoom out" onClick={() => rf.zoomOut({ duration: 160 })}><Minus size={15} /></button>
      <div className="h-px bg-line" />
      <button className={btn} aria-label="Fit view" data-testid="fit" onClick={onFit}><Maximize2 size={14} /></button>
      {map && <>
        <div className="h-px bg-line" />
        <button className={`${btn} ${map.on ? '!text-[#5eead4]' : ''}`} aria-label={map.on ? 'Hide the overview map' : 'Show the overview map'} title={map.on ? 'Hide the overview map' : 'Show the overview map'}
          aria-pressed={map.on} data-testid="minimap-toggle" onClick={map.toggle}><MapIcon size={14} /></button>
      </>}
    </div>
  );
}

export function Empty({ title, text }: { title: string; text: string }) {
  return (
    <div className="absolute inset-0 grid place-items-center p-8">
      <div className="max-w-sm text-center">
        <div className="mx-auto mb-3 grid h-10 w-10 place-items-center rounded-xl border border-line bg-s1 text-dim">
          <Shapes size={18} />
        </div>
        <div className="text-base font-medium text-fg">{title}</div>
        <div className="mt-1 text-sm text-mute">{text}</div>
      </div>
    </div>
  );
}
