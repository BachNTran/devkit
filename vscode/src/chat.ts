// The chat view: the director's thread (or any agent's) and a box to write in (SPEC §4.6). The page is static;
// the extension sends it the thread with postMessage and the script draws it with textContent only, so a
// message can never become markup and a refresh never wipes what the owner is typing.
export function chatHtml(nonce: string): string {
  return `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}';">
<style nonce="${nonce}">
body{font:13px var(--vscode-font-family);color:var(--vscode-foreground);padding:4px 8px;display:flex;flex-direction:column;height:100vh;box-sizing:border-box;margin:0}
#log{flex:1;overflow:auto}
.msg{margin:6px 0;padding:4px 8px;border-radius:6px;white-space:pre-wrap;word-break:break-word}
.human{background:var(--vscode-editorWidget-background);margin-left:18px}.agent{border-left:3px solid var(--vscode-focusBorder)}
.who{font-size:11px;opacity:.7}
#err{color:var(--vscode-errorForeground)}
textarea{width:100%;box-sizing:border-box;min-height:52px;font:inherit;color:var(--vscode-input-foreground);background:var(--vscode-input-background);border:1px solid var(--vscode-input-border,transparent)}
select,button{font:inherit;color:var(--vscode-button-secondaryForeground);background:var(--vscode-button-secondaryBackground);border:1px solid var(--vscode-contrastBorder,transparent);border-radius:4px;padding:3px 8px;margin:3px 4px 3px 0;cursor:pointer}
button:focus-visible,select:focus-visible{outline:1px solid var(--vscode-focusBorder)}
</style></head><body>
<div><label>Agent <select id="agent" aria-label="Agent"></select></label></div>
<div id="log" aria-live="polite"></div><div id="err"></div>
<textarea id="text" placeholder="Write to the agent (Ctrl+Enter sends)" aria-label="Message"></textarea>
<div><button id="send">Send</button></div>
<script nonce="${nonce}">
const vscode = acquireVsCodeApi();
const $ = (id) => document.getElementById(id);
const send = () => { const t = $('text').value.trim(); if (!t) return; vscode.postMessage({ cmd: 'send', text: t }); $('text').value = ''; };
$('send').addEventListener('click', send);
$('text').addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); } });
$('agent').addEventListener('change', () => vscode.postMessage({ cmd: 'agent', id: $('agent').value }));
window.addEventListener('message', (ev) => {
  const d = ev.data; if (!d || d.type !== 'thread') return;
  const sel = $('agent'); sel.replaceChildren();
  for (const id of d.agents) { const o = document.createElement('option'); o.value = id; o.textContent = id; o.selected = id === d.agent; sel.append(o); }
  const log = $('log'); const atEnd = log.scrollTop + log.clientHeight >= log.scrollHeight - 8; log.replaceChildren();
  for (const m of d.messages) {
    const div = document.createElement('div'); div.className = 'msg ' + (m.from === 'human' ? 'human' : 'agent');
    const who = document.createElement('div'); who.className = 'who'; who.textContent = (m.from === 'human' ? 'you' : d.agent) + ' · ' + m.at.slice(0, 16).replace('T', ' ') + (m.item ? ' · ' + m.item : '');
    const body = document.createElement('div'); body.textContent = m.text || (m.attachments ? '(' + m.attachments.length + ' attachment(s), open on the hub)' : '');
    div.append(who, body); log.append(div);
  }
  if (atEnd) log.scrollTop = log.scrollHeight;
  $('err').textContent = d.error || '';
});
vscode.postMessage({ cmd: 'ready' });
</script></body></html>`;
}
