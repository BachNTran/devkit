// WRK-10: one picture of every repo and module a work item touches (work item popup).
import { useStore } from '../store';
import { layerColor } from '../lib/theme';
import { goModule } from '../lib/actions';
import type { WorkItem } from '../types';

/** WRK-10: one picture of every repo and module an item touches. */
export function ItemMap({ w }: { w: WorkItem }) {
  const ix = useStore((s) => s.ix)!;
  const mods = (w.touches ?? []).map((t) => ix.model.modules[t]).filter(Boolean);
  if (!mods.length) return null;
  const repoOf = (id: string) => ix.model.modules[id]?.repo ?? 'workspace';
  const repos = [...new Set(mods.map((m) => repoOf(m.id)))];
  const repoTitle = (r: string) => {
    const top = Object.values(ix.model.modules).find((m) => m.repo === r && (!m.parent || ix.model.modules[m.parent]?.repo !== r));
    return top?.title ?? r;
  };
  return (
    <div className="px-4 pb-3" data-testid="item-map">
      <div className="mb-1.5 text-2xs font-medium uppercase tracking-[0.08em] text-dim">Touches {repos.length > 1 ? `${repos.length} repos` : ''}</div>
      <div className="relative pl-3">
        <span className="absolute bottom-3 left-[5px] top-1 w-px bg-line2" aria-hidden />
        {repos.map((r) => (
          <div key={r} className="relative mb-2 rounded-lg border border-line bg-white/[0.02] p-2" data-repo={r}>
            <span className="absolute -left-[7px] top-3 h-px w-[7px] bg-line2" aria-hidden />
            <div className="mb-1 text-2xs text-dim">repo · <span className="text-fg/80">{repoTitle(r)}</span></div>
            <div className="flex flex-wrap gap-1.5">
              {mods.filter((m) => repoOf(m.id) === r).map((m) => (
                <button key={m.id} onClick={() => goModule(m.id, w.place?.module === m.id ? w.place.facet ?? '' : '')} data-module={m.id}
                  className={`inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-xs hover:bg-white/[0.05] ${w.place?.module === m.id ? 'border-[#5eead4]/60 text-fg' : 'border-line2 text-fg/85'}`}>
                  <span className="h-3 w-[3px] rounded-full" style={{ background: layerColor(m.layer) }} />{m.title}
                  {w.place?.module === m.id && <span className="text-2xs text-[#5eead4]">· asked{w.place.block ? ` on ${w.place.block}` : ''}</span>}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
