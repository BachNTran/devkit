// DIA-18 (WI-0051): every element is the dev kit's or the content's. Modules carry `origin` from the engine
// (ENG-REQ-031); work items and releases take it from the modules they touch, else their repo.
import type { ModelIndex } from './model';
import type { ModuleView, WorkItem } from '../types';

export type Origin = 'devkit' | 'content' | 'mixed' | 'workspace';

export function moduleOrigin(ix: ModelIndex, id: string | null | undefined): Origin | undefined {
  const m: ModuleView | undefined = id ? ix.model.modules[id] : undefined;
  if (!m) return undefined;
  if (m.origin) return m.origin;
  // an older engine without origin: inside the installed dev kit dir, else content
  if (!m.parent) return 'workspace';
  const kit = ix.model.workspace.devkit?.installed?.path;
  return kit && kit !== '.' && (m.path === kit || m.path.startsWith(kit + '/')) ? 'devkit' : 'content';
}

const merge = (os: (Origin | undefined)[]): Origin | undefined => {
  const set = new Set(os.filter((o): o is Origin => !!o && o !== 'workspace'));
  if (set.has('mixed') || set.size > 1) return 'mixed';
  return set.size ? [...set][0] : undefined;
};

export function itemOrigin(ix: ModelIndex, w: WorkItem): Origin | undefined {
  const touched = merge((w.touches ?? []).map((t) => moduleOrigin(ix, t)));
  if (touched) return touched;
  const repo = w.repo ? ix.model.workspace.repos.find((r) => r.id === w.repo)?.module : undefined;
  return repo ? moduleOrigin(ix, repo) : undefined;
}

export function releaseOrigin(ix: ModelIndex, r: { items?: string[]; repo?: string | null }): Origin | undefined {
  const fromItems = merge((r.items ?? []).map((id) => ix.workItem(id)).filter(Boolean).map((w) => itemOrigin(ix, w!)));
  if (fromItems) return fromItems;
  const repo = r.repo ? ix.model.workspace.repos.find((x) => x.id === r.repo)?.module : undefined;
  return repo ? moduleOrigin(ix, repo) : undefined;
}

export const ORIGIN: Record<Exclude<Origin, 'workspace'>, { label: string; c: string }> = {
  devkit: { label: 'dev kit', c: '#5eead4' },
  content: { label: 'content', c: '#cdd8d0' },
  mixed: { label: 'dev kit + content', c: '#93a299' },
};
