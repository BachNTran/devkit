// Code in the hub (WI-0014, WI-0015; SPEC §5.2, §5.3): read one artifact through the engine, highlight it,
// and link to the hub's editor. Live mode only: a static page has no engine to read files from.
import { fetchEditorAccess, LIVE, NeedPasscode } from './source';

export interface ArtifactText {
  module: string; path: string; role: string; sha256: string; size: number; language: string;
  text?: string; binary?: boolean; truncated?: boolean;
}
/** `session: false`: an editor runs, but its link waits for the passcode (WI-0077). */
export interface EditorInfo { configured: boolean; session?: boolean; url?: string; root?: string; token?: string }

/** `src/x.c`, `src/x.c:42` or `src/x.c#L42` -> path and line. */
export function splitRef(ref: string): { path: string; line?: number } {
  const m = /^(.*?)(?::(\d+)|#L(\d+))$/.exec(ref);
  return m ? { path: m[1], line: Number(m[2] ?? m[3]) } : { path: ref };
}

export async function fetchArtifact(module: string, path: string): Promise<ArtifactText> {
  const res = await fetch(`/api/file?module=${encodeURIComponent(module)}&path=${encodeURIComponent(path)}`);
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.error ?? `GET /api/file → ${res.status}`);
  return body as ArtifactText;
}

// WI-0077 (owner, Q-17: "cache the token for access"): once the passcode unlocked the editor, its link is kept
// for this tab (sessionStorage), so the owner is asked once per tab; closing the tab forgets it.
const EDITOR_KEY = 'devkit-editor';
const keptEditor = (): EditorInfo | null => {
  try { const e = JSON.parse(sessionStorage.getItem(EDITOR_KEY) ?? 'null') as EditorInfo | null; return e?.url ? e : null; } catch { return null; }
};
const keepEditor = (e: EditorInfo) => { try { if (e.url) sessionStorage.setItem(EDITOR_KEY, JSON.stringify(e)); } catch { /* private mode: ask again next time */ } };

let editor: Promise<EditorInfo> | null = null;
export function editorInfo(): Promise<EditorInfo> {
  if (!LIVE) return Promise.resolve({ configured: false });
  const kept = keptEditor();
  if (kept) return Promise.resolve(kept);
  editor ??= fetchEditorAccess().then((e) => { keepEditor(e); return e; });
  return editor;
}
/** Ask the engine again with the approver session (run it through asApprover); NeedPasscode when it still says no. */
export async function unlockEditor(): Promise<EditorInfo> {
  editor = null;
  const e = await editorInfo();
  if (e.configured && !e.url) { editor = null; throw new NeedPasscode('the editor needs the passcode'); }
  return e;
}

/** openvscode-server URL that opens the workspace folder and, if given, one file (`rel` from the workspace root). */
export function editorLink(e: EditorInfo, rel?: string): string | null {
  if (!e.configured || !e.url || !e.root) return null;
  const root = e.root.replace(/\/+$/, '');
  const q = new URLSearchParams();
  if (e.token) q.set('tkn', e.token);
  q.set('folder', root);
  if (rel) {
    const host = new URL(e.url).host;
    q.set('payload', JSON.stringify([['openFile', `vscode-remote://${host}${root}/${rel.replace(/^\/+/, '')}`]]));
  }
  return `${e.url.replace(/\/+$/, '')}/?${q.toString()}`;
}

// ---- a small highlighter: comments, strings, numbers, keywords. No dependency; good enough to read. ----
const KW: Record<string, string> = {
  c: 'auto break case char const continue default do double else enum extern float for goto if inline int long register return short signed sizeof static struct switch typedef union unsigned void volatile while bool true false NULL uint8_t uint16_t uint32_t int8_t int16_t int32_t size_t #include #define #if #ifdef #ifndef #endif #else #pragma',
  ts: 'abstract as async await break case catch class const continue default delete do else enum export extends false finally for from function if implements import in instanceof interface let new null of private protected public readonly return static super switch this throw true try type typeof undefined var void while yield',
  python: 'and as assert async await break class continue def del elif else except False finally for from global if import in is lambda None nonlocal not or pass raise return True try while with yield self',
  shell: 'if then else elif fi for while do done case esac in function return local export set echo exit',
  yaml: 'true false null yes no',
  json: 'true false null',
  cmake: 'add_library add_executable target_link_libraries target_include_directories include project cmake_minimum_required set if else endif foreach endforeach function endfunction add_subdirectory enable_testing add_test',
};
KW.js = KW.ts; KW.cpp = KW.c + ' class namespace template typename public private protected virtual override new delete this nullptr';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** HTML for one file: every token escaped, wrapped in <span class="tk-…">. */
export function highlight(text: string, language: string): string {
  const hash = ['python', 'shell', 'yaml', 'cmake', 'toml'].includes(language);
  const slash = ['c', 'cpp', 'ts', 'js', 'css', 'json', 'rust', 'go'].includes(language);
  if (!hash && !slash) return esc(text);
  const words = new Set((KW[language] ?? '').split(' ').filter(Boolean));
  const parts = [
    slash ? String.raw`\/\*[\s\S]*?\*\/|\/\/[^\n]*` : String.raw`#[^\n]*`,
    String.raw`"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'` + (language === 'ts' || language === 'js' ? '|`(?:\\\\.|[^`\\\\])*`' : ''),
    String.raw`\b(?:0x[0-9a-fA-F]+|\d+(?:\.\d+)?)[uUlLfF]*\b`,
    String.raw`#?[A-Za-z_][A-Za-z0-9_]*`,
  ];
  const re = new RegExp(parts.map((p) => `(${p})`).join('|'), 'g');
  let out = '';
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    out += esc(text.slice(last, m.index));
    const [tok, com, str, num, word] = m;
    const cls = com ? 'com' : str ? 'str' : num ? 'num' : word && words.has(word) ? 'kw' : '';
    // a span never crosses a line break, so the view can split the HTML into lines
    out += cls ? tok.split('\n').map((p) => (p ? `<span class="tk-${cls}">${esc(p)}</span>` : '')).join('\n') : esc(tok);
    last = m.index + tok.length;
  }
  return out + esc(text.slice(last));
}
