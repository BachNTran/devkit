import {
  Plus, Pencil, Trash2, LayoutGrid, Workflow, Plug, ListChecks, FlaskConical, FolderTree, Wrench, BookOpen, GitBranch, KanbanSquare, Shapes,
  type LucideIcon,
} from 'lucide-react';

export const LAYER: Record<string, { c: string; name: string }> = {
  foundation: { c: '#5eead4', name: 'foundation' },
  platform: { c: '#a3e635', name: 'platform' },
  product: { c: '#f2b450', name: 'product' },
  workspace: { c: '#93a299', name: 'workspace' },
};
export const layerColor = (l?: string) => LAYER[l ?? '']?.c ?? '#93a299';

export const STATUS: Record<string, { c: string; label: string }> = {
  verified: { c: '#a3e635', label: 'verified' },
  pass: { c: '#a3e635', label: 'pass' },
  stale: { c: '#e39a4f', label: 'stale' },
  failed: { c: '#e0736b', label: 'failed' },
  fail: { c: '#e0736b', label: 'fail' },
  partial: { c: '#7cc8b4', label: 'partial' },
  unverified: { c: '#8da295', label: 'unverified' },
  'not-run': { c: '#8da295', label: 'not run' },
  none: { c: '#5a6a60', label: 'no checks' },
  // work
  planned: { c: '#8da295', label: 'planned' },
  in_progress: { c: '#5eead4', label: 'in progress' },
  blocked: { c: '#e0736b', label: 'blocked' },
  review: { c: '#f2b450', label: 'review' },
  done: { c: '#a3e635', label: 'done' },
  planning: { c: '#8da295', label: 'planning' },
  locked: { c: '#5eead4', label: 'locked' },
  released: { c: '#a3e635', label: 'released' },
};
export const statusColor = (s?: string) => STATUS[s ?? '']?.c ?? '#8da295';
export const statusLabel = (s?: string) => STATUS[s ?? '']?.label ?? s ?? '';

export const REVIEW = '#f2b450';
export const ACCENT = '#5eead4';

export const VIEWPOINT_ICON: Record<string, LucideIcon> = {
  overview: LayoutGrid,
  runtime: Workflow,
  interfaces: Plug,
  requirements: ListChecks,
  tests: FlaskConical,
  anatomy: FolderTree,
  toolchain: Wrench,
  docs: BookOpen,
  workflow: GitBranch,
  work: KanbanSquare,
};
export const viewpointIcon = (v: string): LucideIcon => VIEWPOINT_ICON[v] ?? Shapes;

export const EDGE: Record<string, { c: string; w: number; dash?: string; end: 'arrow' | 'open' | 'circle' | 'none'; op?: number }> = {
  flow: { c: '#8a978f', w: 1.4, end: 'arrow' },
  data: { c: '#7cc8b4', w: 1.3, dash: '5 4', end: 'arrow' },
  uses: { c: '#95a59b', w: 1, end: 'open' },
  provides: { c: '#95a59b', w: 1, end: 'circle' },
  verifies: { c: '#a3e635', w: 1.2, dash: '1.5 4', end: 'arrow' },
  traces: { c: '#d8c79a', w: 1.2, dash: '1.5 4', end: 'arrow' },
  contains: { c: '#4f5c55', w: 1, end: 'none', op: 0.55 },
  event: { c: '#cdd8d0', w: 1.4, end: 'arrow' },
};
export const edgeStyle = (k: string) => EDGE[k] ?? EDGE.flow;

/** Height of the phone bottom sheet at its two snaps (fraction of the window). */
export const SHEET_MID = 0.46;
export const SHEET_FULL = 0.9;

/** Artifact role colours (anatomy facet, inspector). */
const ROLE_COLOR: Record<string, string> = {
  source: '#5eead4', include: '#7cc8b4', requirements: '#d8c79a', testplan: '#e6dcb8', tests: '#a3e635', fakes: '#c5e88a',
  build: '#f2b450', docs: '#cfd9d2', facets: '#5eead4', manifest: '#f0f5f1', lock: '#93a299', traveler: '#93a299',
};
export const roleColor = (r?: string) => ROLE_COLOR[r ?? ''] ?? '#93a299';

/** DIA-10: the draft marks on a block (SPEC §3.2). */
export const DRAFT_ICON = { added: Plus, edited: Pencil, removed: Trash2 } as const;
export const DRAFT_TEXT = { added: 'draft: added', edited: 'draft: edited', removed: 'draft: removed' } as const;
