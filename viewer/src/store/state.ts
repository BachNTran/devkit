// The store's shape (split by concern into slices: navigation, review, feedback, drafts; WI-0039).
import type { AgentsFeed, AttentionFeed, ChatFeed, FacetDraft, FacetView, Feedback, Model, ModuleView, NodeView } from '../types';
import type { ModelIndex, View } from '../lib/model';

export interface HotState {
  module?: string;
  facet?: string;
  selected?: string | null;
  approvals?: Record<string, string>;
  replies?: Record<string, { at: string; text: string }[]>;
}

/** Right-click menu: on a block, a link, or the empty canvas (flow = canvas coordinates of the click). */
export interface Menu { x: number; y: number; on: 'node' | 'edge' | 'pane' | 'mark'; id?: string; flow?: { x: number; y: number } }
export type Dialog =
  | { kind: 'feedback'; module: string; facet?: string; block?: string; label: string }
  | { kind: 'edit'; module: string; facet: string; node: string }
  | { kind: 'ask'; module: string; facet?: string; block?: string; label: string }
  | { kind: 'note'; module: string; facet: string; mark: string }
  /** SPEC §4.10: ask for the approver passcode (create it the first time), then run the approval */
  | { kind: 'passcode'; setup: boolean; then: () => Promise<void>; why?: string };

export interface Toast { id: number; text: string; tone?: 'ok' | 'warn' | 'err' }

export interface State {
  model: Model | null;
  ix: ModelIndex | null;
  error: string | null;
  module: string;
  facet: string;
  selected: string | null;
  /** key -> approved node hash (local, in-memory; in live mode an optimistic overlay) */
  approvals: Record<string, string>;
  /** live: this tab holds an approver session (the passcode was entered; SPEC §4.10) */
  approver: boolean;
  /** local thread replies (static preview) keyed by work item id */
  replies: Record<string, { at: string; text: string }[]>;
  palette: boolean;
  diag: boolean;
  drawer: boolean; // phone module tree
  rail: boolean; // desktop rail open
  info: boolean; // phone: module info sheet
  sheet: 'mid' | 'full';
  fitNonce: number;
  focus: { node: string; nonce: number } | null;
  reviewIdx: number;
  /** block popup: the Details fold is open (DOC-8); kept while moving between blocks */
  details: boolean;
  /** the keys overlay (`?`, DIA-19) */
  keys: boolean;
  /** the release the Releases page shows (palette: jump to release) */
  release: string | null;
  /** the chat thread open in the chat panel (kept so back returns to it, WI-0065) */
  chatAgent: string;
  /** position in the hub's own history (0 = the first entry; the on-screen back is off there) */
  histIdx: number;
  /** the module tree's legend is unfolded (DIA-17: folded by default) */
  legend: boolean;
  /** desktop page rail shows labels beside the icons (WI-0059) */
  nav: boolean;
  toast: Toast | null;
  /** feedback not yet in the model: static mode keeps it here (and in local storage); live mode until the engine echoes it */
  localFeedback: Feedback[];
  /** viewer-side drafts keyed `module|facet`; null = discarded. Overrides facet.draft from the model. */
  drafts: Record<string, FacetDraft | null>;
  menu: Menu | null;
  /** the hub's feedback button (WI-0029): picking elements, then writing the note */
  hubNote: null | 'pick' | 'write';
  /** DIA-12 sketch tool: 'select' = normal canvas */
  tool: 'select' | 'note' | 'rect' | 'ellipse' | 'arrow' | 'pen';
  /** top-bar panels: progress hub (WI-0012), while you were away (WI-0013) */
  panel: null | 'progress' | 'away' | 'agents' | 'chat' | 'attention';
  /** SPEC §4.7 attention queue (live mode only) */
  attention: AttentionFeed | null;
  /** SPEC §4.6 chat thread summaries (live mode only) */
  chat: ChatFeed | null;
  /** SPEC §4.5 live agent feed (live mode only) */
  agents: AgentsFeed | null;
  /** live (engine API) or static build — components read the mode here, never from the API module */
  live: boolean;
  /** primary-bar pages that replace the canvas (DIA-15); null = the module canvas */
  page: null | 'docs' | 'releases' | 'devkit' | 'backlog' | 'analysis';
  dialog: Dialog | null;
  /** the doc open on the Docs page (workspace-relative path; SPEC §5.4) */
  doc: string | null;

  setModel: (m: Model) => void;
  setError: (e: string) => void;
  navigate: (v: View, opts?: { fromHash?: boolean; select?: string | null }) => void;
  select: (id: string | null) => void;
  approve: (module: string, facet: string, node: NodeView) => Promise<void>;
  approveModule: (m: ModuleView) => Promise<void>;
  /** static: undo an approval given in this browser; live: revoke it in the engine (passcode) */
  unapprove: (module: string, facet: string, node: string) => Promise<void>;
  /** live: run an approve or revoke (or open the editor, set the API key) as the owner, asking for the passcode
   *  first when this tab has no session; `why` titles the dialog */
  asApprover: (run: () => Promise<void>, why?: string) => Promise<void>;
  reply: (item: string, text: string) => Promise<void>;
  set: (p: Partial<State>) => void;
  fit: () => void;
  focusNode: (id: string) => void;
  say: (text: string, tone?: Toast['tone']) => void;
  leaveFeedback: (module: string, facet: string | undefined, block: string | undefined, text: string) => Promise<void>;
  /** `marks`: a sketch-only change, allowed on derived facets too (DIA-12) */
  changeDraft: (module: string, facet: FacetView, fn: (d: FacetDraft) => FacetDraft, opts?: { marks?: boolean }) => FacetDraft | null;
  discardDraft: (module: string, facet: string) => void;
}

export const approvalKey = (module: string, facet: string, node: string) => `${module}|facet:${facet}#${node}`;
export const draftKey = (module: string, facet: string) => `${module}|${facet}`;

export type SetState = (p: Partial<State> | ((s: State) => Partial<State>)) => void;
export type GetState = () => State;
export type Slice<K extends keyof State> = (set: SetState, get: GetState) => Pick<State, K>;
