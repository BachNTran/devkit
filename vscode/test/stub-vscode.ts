// The slice of the VS Code API the extension uses, recorded so a test can drive the built bundle in Node.
// Not VS Code: it proves the glue runs against the API's shapes, not that VS Code draws it.
export function stubVscode(opts: { hubUrl: string; root: string; file: string; line: number; input: string }) {
  class Uri {
    constructor(readonly scheme: string, readonly path: string) {}
    toString() { return `${this.scheme}:${this.path}`; }
    static file(p: string) { return new Uri("file", p); }
    static parse(s: string) { const u = new URL(s); return Object.assign(new Uri(u.protocol.slice(0, -1), u.pathname), { toString: () => s }); }
    static joinPath(b: Uri, ...p: string[]) {
      const out: string[] = [];
      for (const s of [...b.path.split("/"), ...p.flatMap((x) => x.split("/"))]) { if (s === "..") out.pop(); else if (s && s !== ".") out.push(s); }
      return new Uri(b.scheme, "/" + out.join("/"));
    }
  }
  class EventEmitter { listeners: (() => void)[] = []; event = (l: () => void) => { this.listeners.push(l); return { dispose() {} }; }; fire() { for (const l of this.listeners) l(); } }
  const rec = {
    commands: new Map<string, (...a: unknown[]) => unknown>(), trees: new Map<string, any>(), views: new Map<string, any>(),
    status: [] as any[], panels: [] as any[], opened: [] as string[], external: [] as string[], shown: [] as { uri: string; line?: number }[], messages: [] as string[],
  };
  const disposable = { dispose() {} };
  const vscode = {
    Uri, EventEmitter,
    TreeItem: class { constructor(public label: string, public collapsibleState?: number) {} },
    ThemeIcon: class { constructor(public id: string, public color?: unknown) {} },
    ThemeColor: class { constructor(public id: string) {} },
    Range: class { constructor(public startLine: number, public startCharacter: number, public endLine: number, public endCharacter: number) {} },
    TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 }, ViewColumn: { One: 1, Beside: -2 }, StatusBarAlignment: { Left: 1, Right: 2 },
    window: {
      activeTextEditor: { document: { uri: Uri.file(opts.file) }, selection: { start: { line: opts.line - 1 }, end: { line: opts.line - 1 } } },
      createStatusBarItem: () => { const s = { text: "", visible: false, show() { s.visible = true; }, hide() { s.visible = false; }, dispose() {} }; rec.status.push(s); return s; },
      registerTreeDataProvider: (id: string, p: unknown) => { rec.trees.set(id, p); return disposable; },
      registerWebviewViewProvider: (id: string, p: unknown) => { rec.views.set(id, p); return disposable; },
      createWebviewPanel: () => {
        let onMsg: (m: unknown) => void = () => {};
        const p = { title: "", webview: { html: "", cspSource: "vscode-resource:", onDidReceiveMessage: (f: (m: unknown) => void) => { onMsg = f; } }, onDidDispose() {}, reveal() {}, send: (m: unknown) => onMsg(m) };
        rec.panels.push(p); return p;
      },
      showTextDocument: async (uri: Uri, o: { selection?: { startLine: number } }) => { rec.shown.push({ uri: uri.toString(), line: o.selection && o.selection.startLine + 1 }); },
      showInputBox: async () => opts.input,
      showInformationMessage: async (m: string) => { rec.messages.push(m); return undefined; },
      showWarningMessage: async (m: string) => { rec.messages.push(m); return undefined; },
      showErrorMessage: async (m: string) => { rec.messages.push(m); return undefined; },
      onDidChangeActiveTextEditor: () => disposable,
    },
    commands: {
      registerCommand: (id: string, f: (...a: unknown[]) => unknown) => { rec.commands.set(id, f); return disposable; },
      executeCommand: async () => undefined,
    },
    workspace: {
      workspaceFolders: [{ uri: Uri.file(opts.root) }],
      getConfiguration: () => ({ get: (_k: string, d: unknown) => opts.hubUrl ?? d }),
      findFiles: async () => [Uri.file(opts.root + "/devkit.workspace.yaml")],
      onDidChangeConfiguration: () => disposable,
    },
    env: { openExternal: async (u: Uri) => { rec.external.push(u.toString()); return true; } },
  };
  return { vscode, rec };
}
