// SPEC §5 — model.json, the only thing the viewer reads. The model and the file formats come from the dev
// kit's one contract (contract, WI-0038); only viewer-side and API-only shapes are declared here.
import type {
  DraftEdgeOp, DraftNodeOp, FacetDraft as FileDraft, FeedbackItem, ModuleView, NodeView, SinceApproval, SketchMark,
} from '../../contract/index.ts';

export type {
  Model, ModuleView, FacetView, NodeView, EdgeView, RepoView, DevkitView, Diagnostic, EntryView, SinceApproval,
  ModuleStatus, EnvStatus, TestResult, WorkItem, Release, FeedbackItem, NodeStyle, Place, ThreadEntry, ItemSource,
  DraftNodeOp, DraftEdgeOp, SketchMark, DocsNode, DocsGroup, DocsLeaf,
} from '../../contract/index.ts';

export type Layer = ModuleView['layer'];
export type Review = NodeView['review'];
export type Provided = ModuleView['provides'][number];
export type Operation = NonNullable<Provided['operations']>[number];
export type Required = ModuleView['requires'][number];
export type Artifact = ModuleView['artifacts'][number];
export type Requirement = ModuleView['requirements'][number];
export type TestCase = ModuleView['tests'][number];
export type VerifyEnv = ModuleView['verify'][number];
export type FileChange = SinceApproval['changed'][number]['change'];
export type MarkType = SketchMark['type'];

/** A feedback item with the module it is about (Model.feedback). */
export type Feedback = FeedbackItem & { module: string };

/** The viewer's working draft: the file shape with its op lists always present (see normDraft). */
export type FacetDraft = Omit<FileDraft, 'nodes' | 'edges'> & { nodes: DraftNodeOp[]; edges: DraftEdgeOp[] };

/** GET /api/diff (live only). */
export interface FileDiff { module: string; path: string; change: FileChange | 'same'; patch: string | null; note?: string }

// SPEC §4.5 — live agent status (WRK-14), from GET /api/agents and SSE `agents`; never in model.json
export type AgentState = 'running' | 'waiting' | 'done';
export interface AgentView {
  id: string; role?: string; item?: string; release?: string; doing?: string;
  state: AgentState; started: string; updated: string;
  log?: { at: string; state: AgentState; doing?: string }[];
  /** not done and no report for 15 minutes */
  stale: boolean;
  /** WI-0053: updated within the last 90 seconds (an older engine leaves it out) */
  online?: boolean;
  /** WI-0053: the last 20 activity log entries, oldest first */
  activity?: AgentActivity[];
}
export type ActivityKind = 'step' | 'read' | 'run' | 'spawn' | 'done';
export interface AgentActivity { at: string; text: string; kind: ActivityKind }
export interface AgentsFeed {
  at: string; agents: AgentView[];
  releases: { id: string; title?: string; status: string; repo?: string | null; items: number; done: number }[];
}

// SPEC §4.6 — chat with agents (WI-0018), from /api/chat and SSE `chat`; never in model.json
/** WI-0048: a pasted or attached file, stored beside the thread; served by GET /api/chat/<agent>/files/<file>. */
export interface ChatAttachment { name: string; file: string; type: string; bytes: number; image: boolean }
export interface ChatMessage { id: number; at: string; from: 'human' | 'agent'; text: string; item?: string; attachments?: ChatAttachment[] }
export interface ChatSummary { agent: string; messages: number; last?: ChatMessage; unread: { human: number; agent: number } }
export interface ChatFeed { at: string; agent?: string; threads: ChatSummary[] }
export interface ChatThread {
  devkit?: 1; agent: string; messages: ChatMessage[]; read: { human: number; agent: number }; unread: { human: number; agent: number };
}


// SPEC §4.7 — the attention queue (WRK-15, WI-0045), from GET /api/attention; never in model.json
export type AttentionKind = 'blocked' | 'question' | 'decision' | 'review' | 'approval' | 'chat' | 'unfiled' | 'inbox' | 'feedback';
export interface AttentionEntry {
  kind: AttentionKind; title: string; topic: string; rank: number; impact: number; urgency: number;
  at: string | null; age: number | null;
  source: { type: 'item' | 'module' | 'feedback' | 'inbox' | 'chat'; id: string; module?: string; item?: string; agent?: string; entry?: number };
  link: string;
}
export interface AttentionGroup { topic: string; rank: number; count: number; entries: AttentionEntry[] }
/** SPEC §4.12 — a run-checks request and the hub's view of them (GET /api/checks). */
export interface ChecksRequest {
  id: string; at: string; by: string; status: 'pending' | 'done'; module?: string; facet?: string;
  done?: { at: string; by: string; result: 'pass' | 'fail'; summary?: string };
}
export interface ChecksFeed { at: string; pending: ChecksRequest[]; last: ChecksRequest | null }
export interface AttentionFeed { at: string; formula: string; total: number; groups: AttentionGroup[] }

// SPEC §4.8 — the review backlog (WRK-16, WI-0046), from GET /api/backlog; never in model.json
export interface BacklogEntry {
  kind: 'item' | 'module' | 'doc'; id: string; title: string; change: 'new' | 'changed'; seen: string | null; changed?: string[];
  links: { modules: string[]; docs: string[]; facets: string[]; files: string[] }; link: string;
}
export interface BacklogFeed { at: string; owner: string; total: number; entries: BacklogEntry[] }

// SPEC §4.9 — usage and cost (WRK-17, WRK-19, WI-0047, WI-0055), from GET /api/usage; never in model.json
export interface UsageTally { messages: number; tokens: { input: number; output: number; cache_write: number; cache_read: number }; cost: number; unpriced: number }
export interface UsageSplit { director: UsageTally; agent: UsageTally; total: UsageTally }
export interface UsageFeed {
  at: string; filter: Record<string, string | null>; logs: { found: boolean; files: number }; rates: { file: string; count: number };
  total: UsageTally; byRole: { director: UsageTally; agent: UsageTally };
  byItem: (UsageSplit & { item: string; release?: string; agents: string[] })[];
  byRelease: (UsageSplit & { release: string })[];
  unattributed: UsageTally; unpricedModels: string[];
}
