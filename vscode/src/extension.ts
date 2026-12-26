// VS Code glue (WI-0078): side bar, status bar, module panel, chat view and commands over the hub's HTTP API.
// Web-compatible: only the vscode API, fetch and timers; no Node module is imported (the web bundle proves it).
import * as vscode from "vscode";
import type { Model, ModuleView } from "../../contract/index.ts";
import { type AgentStatus, type Attention, type HubClient, hubClient } from "./api.ts";
import { chatHtml } from "./chat.ts";
import { panelHtml } from "./panel.ts";
import { STATUS_ICON, type TreeNode, blockAt, facetOf, hubLink, moduleAt, moduleTree, splitRef, statusLine } from "./tree.ts";

let client: HubClient;
let model: Model | null = null;
let attention: Attention | null = null;
let agents: AgentStatus[] = [];
let root: vscode.Uri | undefined;
let hubError = "";

const nonce = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
const hubUrl = () => vscode.workspace.getConfiguration("devkit").get<string>("hubUrl", "http://127.0.0.1:4477");
const openExternal = (url: string) => vscode.env.openExternal(vscode.Uri.parse(url, true));

/** The workspace root the model's paths are relative to: the folder holding devkit.workspace.yaml (the shallowest). */
async function findRoot(): Promise<vscode.Uri | undefined> {
  const found = await vscode.workspace.findFiles("**/devkit.workspace.yaml", "**/node_modules/**", 20);
  found.sort((a, b) => a.path.length - b.path.length);
  return found[0] ? vscode.Uri.joinPath(found[0], "..") : vscode.workspace.workspaceFolders?.[0]?.uri;
}
const wsRel = (uri: vscode.Uri): string | null =>
  root && uri.scheme === root.scheme && uri.path.startsWith(root.path.replace(/\/$/, "") + "/") ? uri.path.slice(root.path.replace(/\/$/, "").length + 1) : null;

function editorPlace(): { file: string; module: ModuleView; rel: string; from: number; to: number } | null {
  const ed = vscode.window.activeTextEditor;
  const file = ed && wsRel(ed.document.uri);
  const at = model && file ? moduleAt(model, file) : null;
  if (!ed || !file || !at) return null;
  return { file, module: at.module, rel: at.rel, from: ed.selection.start.line + 1, to: ed.selection.end.line + 1 };
}
const lines = (p: { from: number; to: number }) => (p.from === p.to ? `${p.from}` : `${p.from}-${p.to}`);

function moduleArg(arg: unknown): ModuleView | null {
  const id = typeof arg === "string" ? arg : (arg as TreeNode | undefined)?.module ?? editorPlace()?.module.id;
  return (id && model?.modules[id]) || null;
}

// ---- side bar: modules -------------------------------------------------------------------------------------
class ModuleTree implements vscode.TreeDataProvider<TreeNode> {
  private emitter = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.emitter.event;
  refresh() { this.emitter.fire(); }
  getChildren(n?: TreeNode): TreeNode[] { return n ? n.children : model ? moduleTree(model) : []; }
  getTreeItem(n: TreeNode): vscode.TreeItem {
    const item = new vscode.TreeItem(n.label, n.children.length ? (n.kind === "repo" ? vscode.TreeItemCollapsibleState.Expanded : vscode.TreeItemCollapsibleState.Collapsed) : vscode.TreeItemCollapsibleState.None);
    item.id = n.id;
    item.description = n.description;
    item.tooltip = n.tooltip;
    const look = n.status ? STATUS_ICON[n.status] : { icon: "repo" };
    item.iconPath = new vscode.ThemeIcon(look.icon, look.color ? new vscode.ThemeColor(look.color) : undefined);
    item.contextValue = n.module ? "module" : "repo";
    if (n.module) item.command = { command: "devkit.showPanel", title: "Show module", arguments: [n.module] };
    return item;
  }
}

// ---- side bar: agents --------------------------------------------------------------------------------------
class AgentTree implements vscode.TreeDataProvider<AgentStatus> {
  private emitter = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.emitter.event;
  refresh() { this.emitter.fire(); }
  getChildren(a?: AgentStatus): AgentStatus[] { return a ? [] : agents; }
  getTreeItem(a: AgentStatus): vscode.TreeItem {
    const item = new vscode.TreeItem(a.id);
    item.description = [a.state, a.online ? "online" : "", a.item ?? "", a.doing ?? ""].filter(Boolean).join(" · ");
    item.tooltip = `${a.id}${a.role ? ` (${a.role})` : ""}: ${a.state}${a.stale ? ", quiet for 15 min" : ""}\n${a.doing ?? ""}`;
    item.iconPath = new vscode.ThemeIcon(a.state === "done" ? "check" : a.online ? "circle-filled" : "circle-outline",
      a.stale ? new vscode.ThemeColor("list.warningForeground") : a.online ? new vscode.ThemeColor("testing.iconPassed") : undefined);
    item.command = { command: "devkit.chatWith", title: "Chat", arguments: [a.id] };
    return item;
  }
}

// ---- module panel beside the code --------------------------------------------------------------------------
let panel: vscode.WebviewPanel | undefined;
let shown: { module: string; facet?: string } | undefined;

function renderPanel() {
  const m = shown && model?.modules[shown.module];
  if (!panel || !m) return;
  panel.title = `Dev Kit: ${m.title}`;
  panel.webview.html = panelHtml(m, facetOf(m, shown!.facet)?.id, nonce(), panel.webview.cspSource);
}

function showPanel(arg?: unknown) {
  const m = moduleArg(arg);
  if (!m) return void vscode.window.showWarningMessage(model ? "Dev Kit: this file is in no module of the hub's workspace." : `Dev Kit: no model from the hub (${hubError || "not loaded yet"}).`);
  shown = { module: m.id, facet: shown?.module === m.id ? shown.facet : undefined };
  if (!panel) {
    panel = vscode.window.createWebviewPanel("devkit.module", "Dev Kit", { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true }, { enableScripts: true, localResourceRoots: [] });
    panel.onDidDispose(() => { panel = undefined; });
    panel.webview.onDidReceiveMessage((msg: { cmd?: string; arg?: string }) => panelMessage(msg));
  } else panel.reveal(undefined, true);
  renderPanel();
}

async function panelMessage(msg: { cmd?: string; arg?: string }) {
  const m = shown && model?.modules[shown.module];
  if (!m || !client) return;
  const arg = typeof msg.arg === "string" ? msg.arg : "";
  switch (msg.cmd) {
    case "facet": shown = { module: m.id, facet: arg }; return renderPanel();
    case "hub": return void openExternal(hubLink(client.base, m.id, shown!.facet));
    case "approve": return void openExternal(hubLink(client.base, m.id)); // WAY-23: the hub asks for the passcode; we never approve
    case "drill": return showPanel(arg);
    case "source": return openSource(m, arg);
  }
}

/** Open a block's `source:` entry (module-relative, maybe with a line) in the first column. */
async function openSource(m: ModuleView, ref: string) {
  const { path, line } = splitRef(ref);
  if (!root || !path || path.startsWith("/") || path.split("/").includes("..")) return void vscode.window.showWarningMessage(`Dev Kit: cannot open '${ref}'.`);
  const uri = vscode.Uri.joinPath(root, ...(m.path ? m.path.split("/") : []), ...path.split("/"));
  try {
    const at = line ? new vscode.Range(line - 1, 0, line - 1, 0) : undefined;
    await vscode.window.showTextDocument(uri, { viewColumn: vscode.ViewColumn.One, selection: at });
  } catch (e) {
    vscode.window.showWarningMessage(`Dev Kit: ${(e as Error).message}`);
  }
}

// ---- chat view ---------------------------------------------------------------------------------------------
class ChatView implements vscode.WebviewViewProvider {
  view?: vscode.WebviewView;
  agent = "director";
  resolveWebviewView(view: vscode.WebviewView) {
    this.view = view;
    view.webview.options = { enableScripts: true, localResourceRoots: [] };
    view.webview.html = chatHtml(nonce());
    view.webview.onDidReceiveMessage(async (msg: { cmd?: string; text?: string; id?: string }) => {
      if (msg.cmd === "agent" && typeof msg.id === "string") this.agent = msg.id;
      if (msg.cmd === "send" && typeof msg.text === "string" && msg.text.trim()) {
        try { await client.say(this.agent, msg.text); } catch (e) { return this.post([], (e as Error).message); }
      }
      void this.load();
    });
    view.onDidChangeVisibility(() => view.visible && void this.load());
  }
  async load() {
    if (!this.view?.visible) return;
    try {
      const t = await client.chat(this.agent);
      this.post(t.messages);
      if (t.unread?.human) await client.markRead(this.agent); // the owner is looking at it now
    } catch (e) { this.post([], (e as Error).message); }
  }
  private post(messages: unknown[], error?: string) {
    const ids = [...new Set(["director", this.agent, ...agents.map((a) => a.id)])];
    void this.view?.webview.postMessage({ type: "thread", agent: this.agent, agents: ids, messages, error });
  }
}

// ---- status bar ---------------------------------------------------------------------------------------------
let moduleItem: vscode.StatusBarItem;
let needsItem: vscode.StatusBarItem;
function renderStatus() {
  const p = editorPlace();
  if (hubError) {
    moduleItem.text = "$(debug-disconnect) Dev Kit: hub offline";
    moduleItem.tooltip = `${hubError}\nSet devkit.hubUrl (now ${hubUrl()}).`;
    moduleItem.command = "workbench.action.openSettings";
    moduleItem.show();
  } else if (p) {
    moduleItem.text = `$(${STATUS_ICON[p.module.status].icon}) ${statusLine(p.module)}`;
    moduleItem.tooltip = `${p.module.title} — click for its diagram and doc`;
    moduleItem.command = "devkit.showPanel";
    moduleItem.show();
  } else moduleItem.hide();
  if (attention && !hubError) {
    needsItem.text = `$(bell${attention.total ? "-dot" : ""}) Needs you ${attention.total}`;
    needsItem.tooltip = attention.groups.slice(0, 5).map((g) => `${g.topic}: ${g.count}`).join("\n") || "Nothing waits on you";
    needsItem.command = { command: "devkit.openInHub", title: "Open hub", arguments: [""] };
    needsItem.show();
  } else needsItem.hide();
}

// ---- data ---------------------------------------------------------------------------------------------------
export function activate(ctx: vscode.ExtensionContext) {
  const modules = new ModuleTree(), agentTree = new AgentTree(), chat = new ChatView();
  moduleItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50);
  needsItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 49);
  let live: AbortController | undefined;

  const connect = () => { try { client = hubClient(hubUrl()); hubError = ""; } catch (e) { hubError = (e as Error).message; } };
  const refresh = async () => {
    if (hubError && !client) return renderStatus();
    try {
      [model, attention] = await Promise.all([client.model(), client.attention()]);
      agents = (await client.agents()).agents;
      hubError = "";
    } catch (e) { hubError = (e as Error).message; }
    modules.refresh(); agentTree.refresh(); renderPanel(); renderStatus(); void chat.load();
  };
  let pending: ReturnType<typeof setTimeout> | undefined;
  const soon = () => { clearTimeout(pending); pending = setTimeout(() => void refresh(), 300); };

  /** Live updates over SSE; reconnects with backoff (2 s doubling to 30 s) and reloads after each reconnect. */
  const watch = async () => {
    live?.abort();
    const ac = (live = new AbortController());
    for (let wait = 2000; !ac.signal.aborted; wait = Math.min(wait * 2, 30000)) {
      try {
        await client.events((e) => {
          wait = 2000;
          if (e.event === "changed") soon();
          else if (e.event === "agents") { try { agents = (JSON.parse(e.data) as { agents: AgentStatus[] }).agents ?? agents; agentTree.refresh(); } catch { /* keep the last feed */ } }
          else if (e.event === "chat") void chat.load();
        }, ac.signal);
      } catch { /* hub down or stream cut: retry below */ }
      if (ac.signal.aborted) return;
      await new Promise((r) => setTimeout(r, wait));
      if (!ac.signal.aborted) await refresh();
    }
  };

  const ask = async () => {
    const p = editorPlace();
    if (!p) return void vscode.window.showWarningMessage("Dev Kit: open a file of a module first (and check the hub is reachable).");
    const where = `${p.file}:${lines(p)}`;
    const text = await vscode.window.showInputBox({ title: "Ask an agent", prompt: `What should be done at ${where}?`, validateInput: (v) => (v.trim() ? undefined : "Write one sentence") });
    if (!text) return;
    const place = { module: p.module.id, ...(blockAt(p.module, p.rel, p.from) ?? {}) };
    try {
      // SPEC §4.4 places a request on a module, facet and block; the file and line go into the sentence after it
      const r = await client.ask(place, `${text.trim()} (at ${where})`);
      const open = await vscode.window.showInformationMessage(`Dev Kit: ${r.created ? "filed" : "added to"} ${r.item}.`, "Open in hub");
      if (open) void openExternal(hubLink(client.base, p.module.id));
    } catch (e) { vscode.window.showErrorMessage(`Dev Kit: ${(e as Error).message}`); }
  };

  const note = async () => {
    const p = editorPlace();
    const where = p ? `${p.file}:${lines(p)}` : "";
    const text = await vscode.window.showInputBox({ title: "Note for the director", prompt: where ? `About ${where}` : "A note to the director's inbox", validateInput: (v) => (v.trim() ? undefined : "Write the note") });
    if (!text) return;
    const targets = p ? [{ kind: "module" as const, module: p.module.id, label: where, "x-file": p.file, "x-line": p.from }] : [];
    try {
      const r = await client.note(text.trim(), targets, p ? hubLink("", p.module.id).slice(1) : undefined);
      vscode.window.showInformationMessage(`Dev Kit: note ${r.entry.id} is in the director's inbox.`);
    } catch (e) { vscode.window.showErrorMessage(`Dev Kit: ${(e as Error).message}`); }
  };

  connect();
  ctx.subscriptions.push(
    moduleItem, needsItem, { dispose: () => live?.abort() },
    vscode.window.registerTreeDataProvider("devkit.modules", modules),
    vscode.window.registerTreeDataProvider("devkit.agents", agentTree),
    vscode.window.registerWebviewViewProvider("devkit.chat", chat),
    vscode.commands.registerCommand("devkit.refresh", refresh),
    vscode.commands.registerCommand("devkit.showPanel", showPanel),
    vscode.commands.registerCommand("devkit.openInHub", (arg?: unknown) => {
      if (!client) return;
      const m = arg === "" ? null : moduleArg(arg);
      void openExternal(m ? hubLink(client.base, m.id) : client.base + "/");
    }),
    vscode.commands.registerCommand("devkit.approveOnHub", (arg?: unknown) => {
      const m = moduleArg(arg); // WAY-23: open the module on the hub; the owner approves there with the passcode
      if (client && m) void openExternal(hubLink(client.base, m.id));
    }),
    vscode.commands.registerCommand("devkit.askAgent", ask),
    vscode.commands.registerCommand("devkit.addNote", note),
    vscode.commands.registerCommand("devkit.chatWith", (id: string) => { chat.agent = id; void vscode.commands.executeCommand("devkit.chat.focus"); void chat.load(); }),
    vscode.window.onDidChangeActiveTextEditor(() => {
      renderStatus();
      const p = editorPlace();
      if (panel && p && p.module.id !== shown?.module) { shown = { module: p.module.id }; renderPanel(); }
    }),
    vscode.workspace.onDidChangeConfiguration((e) => { if (e.affectsConfiguration("devkit.hubUrl")) { connect(); void refresh().then(() => void watch()); } }),
  );
  void findRoot().then((r) => { root = r; return refresh(); }).then(() => { if (client) void watch(); });
}

export function deactivate() { /* the live stream is aborted by its disposable */ }
