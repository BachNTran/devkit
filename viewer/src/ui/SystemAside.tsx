// DIA-14: beside the system diagram, the subject list (every container and card, nested as on the
// canvas; click to go there) and a legend for its colours and lines. Folds away; folded on phones.
import { useState } from 'react';
import { ChevronDown, ChevronRight, CircleHelp, ListTree } from 'lucide-react';
import { useStore, useCurrent } from '../store';
import { layerColor, statusColor, STATUS, edgeStyle } from '../lib/theme';
import { OriginBadge } from './bits';
import { useIsPhone } from '../lib/hooks';
import type { NodeView } from '../types';

/** Desktop: a column beside the canvas (`docked`), so it never covers the diagram. Phone: a folding overlay. */
export function SystemAside({ docked = false }: { docked?: boolean }) {
  const { facet } = useCurrent();
  const phone = useIsPhone();
  const select = useStore((s) => s.select);
  const focusNode = useStore((s) => s.focusNode);
  const [open, setOpen] = useState<boolean | null>(null);
  const [legend, setLegend] = useState(false);
  const isSystem = facet?.viewpoint === 'system';
  const shown = open ?? !phone;
  if (!facet || !isSystem) return null;
  const kids = (g?: string) => facet.nodes.filter((n) => (n.group ?? undefined) === g);
  const row = (n: NodeView, depth: number): React.ReactNode => (
    <div key={n.id}>
      <button onClick={() => { select(n.id); focusNode(n.id); if (phone) setOpen(false); }} data-subject={n.id}
        className="fx-row flex min-h-[30px] w-full items-center gap-1.5 py-1 pr-1.5 text-left text-xs text-fg/85" style={{ paddingLeft: 6 + depth * 11 }}>
        <span className="h-3 w-[3px] shrink-0 rounded-full" style={{ background: layerColor((n.data as { layer?: string } | undefined)?.layer) }} />
        <span className={`min-w-0 truncate ${n.kind === 'group' ? 'font-semibold' : ''}`}>{n.label}</span>
        {n.status && n.status !== 'none' && <span className="ml-auto h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: statusColor(n.status) }} />}
      </button>
      {n.kind === 'group' && kids(n.id).map((c) => row(c, depth + 1))}
    </div>
  );
  const uses = edgeStyle('uses');
  return (
    <aside className={docked
      ? `flex shrink-0 flex-col overflow-hidden border-r border-line bg-[#0c0f0d] ${shown ? 'w-[236px]' : 'w-auto'}`
      : `absolute left-3 top-3 z-10 flex max-h-[calc(100%-24px)] flex-col overflow-hidden rounded-xl border border-line bg-s1/95 shadow-pop backdrop-blur ${shown ? 'w-[236px]' : ''}`}
      data-testid="system-aside" data-open={shown ? '1' : '0'}>
      <button onClick={() => setOpen(!shown)} className={`flex shrink-0 items-center gap-1.5 px-2.5 text-xs font-medium text-fg/90 hover:bg-white/[0.04] ${phone ? 'h-10' : 'h-9'}`} aria-expanded={shown} data-testid="system-aside-toggle">
        <ListTree size={14} className="text-[#5eead4]" /> Subjects
        {shown ? <ChevronDown size={13} className="ml-auto text-dim" /> : <ChevronRight size={13} className="text-dim" />}
      </button>
      {shown && (
        <>
          <div className="min-h-0 flex-1 overflow-y-auto border-t border-line p-1" data-testid="system-subjects">{kids(undefined).map((n) => row(n, 0))}</div>
          <button onClick={() => setLegend(!legend)} aria-expanded={legend} data-testid="system-legend-toggle"
            className="fx-row m-1 flex h-9 shrink-0 items-center gap-1.5 px-2 text-left text-xs text-mute hover:text-fg">
            <CircleHelp size={13} className="text-dim" /> Legend
            <ChevronRight size={13} className={`fx-chev transition-transform ${legend ? 'rotate-90' : ''}`} />
          </button>
          {legend && <div className="shrink-0 border-t border-line px-2.5 py-2 text-2xs text-mute" data-testid="system-legend">
            <div className="flex items-center gap-1.5"><span className="inline-block h-3 w-5 rounded-[4px] border border-white/15 bg-white/[0.03]" />container (repo, subsystem): opens its view</div>
            <div className="mt-1 flex items-center gap-1.5"><span className="inline-block h-3 w-5 rounded-[3px] border border-white/20 bg-[#131916]" />module card: provides ⇥, requires ⇤, tests</div>
            <div className="mt-1 flex items-center gap-1.5"><span className="scale-90"><OriginBadge o="devkit" /></span><span className="scale-90"><OriginBadge o="content" /></span>whose repo it is</div>
            <div className="mt-1 flex items-center gap-1.5"><svg width="20" height="6" aria-hidden><line x1="0" y1="3" x2="20" y2="3" stroke={uses.c} strokeWidth="1.3" /></svg>uses (requires → implements)</div>
            <div className="mt-1.5 flex flex-wrap gap-x-2 gap-y-1">
              {['foundation', 'platform', 'product'].map((l) => <span key={l} className="flex items-center gap-1"><span className="h-2.5 w-[3px] rounded-full" style={{ background: layerColor(l) }} />{l}</span>)}
              {['verified', 'partial', 'stale', 'failed', 'unverified'].map((k) => <span key={k} className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full" style={{ background: STATUS[k].c }} />{STATUS[k].label}</span>)}
            </div>
          </div>}
        </>
      )}
    </aside>
  );
}
