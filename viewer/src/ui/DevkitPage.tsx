// The dev kit page (WI-0027, SPEC §1.1–1.3): the dev kit version in use (the workspace's and the one the
// engine runs from), the foundation path, every repo with its version, and — live only — importing a repo
// into the hub's workspace (WI-0028: the server clones it from main with its submodules, WAY-15).
// Opened from the primary bar's Dev kit tab (DIA-15): store `page === 'devkit'`. Settings (live only, WI-0079):
// the user's own Anthropic API key, set, replaced or removed behind the passcode; only its last 4 are shown.
import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { useStore, useLive } from '../store';
import { deleteAnthropicKey, fetchSecrets, NeedPasscode, postImport, putAnthropicKey, type SecretsStatus } from '../lib/source';
import { Button, KV, Section } from './bits';

export function DevkitPage() {
  const live = useLive();
  const model = useStore((s) => s.model);
  const say = useStore((s) => s.say);
  const open = useStore((s) => s.page === 'devkit');
  const setOpen = (v: boolean) => useStore.getState().set({ page: v ? 'devkit' : null });
  const [url, setUrl] = useState('');
  const [id, setId] = useState('');
  const [branch, setBranch] = useState('main');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  if (!model) return null;
  const kit = model.workspace.devkit;
  const repos = model.workspace.repos ?? [];

  const doImport = async () => {
    if (!url.trim() || busy) return;
    setBusy(true); setErr('');
    try {
      const r = await postImport({ url: url.trim(), ...(id.trim() ? { id: id.trim() } : {}), branch: branch.trim() || 'main' });
      say(`Imported ${r.id} into ${r.path}: ${r.modules} modules${r.errors ? `, ${r.errors} errors` : ''}`, r.errors ? 'warn' : 'ok');
      setUrl(''); setId('');
    } catch (e) {
      setErr((e as Error).message);
    } finally { setBusy(false); }
  };

  return (
    <>
      {open && (
        <div className="fixed inset-0 z-[75] grid place-items-center bg-black/55 p-4" onPointerDown={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
          <div role="dialog" aria-modal="true" data-testid="devkit-page" className="max-h-[90vh] w-[min(560px,100%)] overflow-auto rounded-2xl border border-line2 bg-s2 shadow-pop">
            <div className="flex items-start gap-2 border-b border-line px-4 py-3">
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium text-fg">Dev kit</div>
                <div className="mt-0.5 truncate text-2xs text-dim">Version in use, repos and their versions</div>
              </div>
              <button aria-label="Close" onClick={() => setOpen(false)} className="grid h-7 w-7 place-items-center rounded-md text-mute hover:bg-white/[0.06]"><X size={14} /></button>
            </div>

            <Section title="Dev kit in use">
              {kit ? (
                <>
                  <KV k="workspace">{kit.installed ? <>{kit.installed.version ?? 'no version'} <span className="text-dim">· {kit.installed.path}</span></> : <span className="text-dim">none (bundled schemas)</span>}</KV>
                  <KV k="engine">{kit.engine.version ?? 'no version'} <span className="text-dim">· {kit.engine.path}</span></KV>
                  <KV k="foundation"><span className="font-mono text-xs">{kit.foundation}</span></KV>
                  {kit.installed && !kit.same && kit.installed.version !== kit.engine.version && (
                    <div className="mt-1 text-xs text-[#fbbf24]" data-testid="devkit-differs">The engine runs from a different dev kit than the workspace uses.</div>
                  )}
                </>
              ) : <div className="text-xs text-dim">This model has no dev kit info (older engine).</div>}
            </Section>

            <Section title="Repos">
              <table className="w-full text-sm" data-testid="devkit-repos">
                <tbody>
                  {repos.map((r) => (
                    <tr key={r.id} className="border-t border-line first:border-t-0">
                      <td className="py-1.5 pr-3 font-mono text-xs">{r.id}</td>
                      <td className="py-1.5 pr-3">{r.version ?? <span className="text-dim">—</span>}</td>
                      <td className="py-1.5 text-xs text-dim">
                        {r.changed?.length ? <span className="text-[#fbbf24]">{r.changed.length} changed, bump patch</span> : r.version ? (r.versions.includes(r.version) ? 'recorded' : 'no manifest') : r.path}
                      </td>
                    </tr>
                  ))}
                  {!repos.length && <tr><td className="text-xs text-dim">No repo info in this model.</td></tr>}
                </tbody>
              </table>
            </Section>

            {live && <ApiKeySettings />}

            {live && (
              <Section title="Import a repo">
                <div className="grid gap-2">
                  <input data-testid="import-url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://… or git@host:owner/repo.git"
                    className="h-9 rounded-lg border border-line2 bg-white/[0.03] px-3 text-sm text-fg outline-none focus:border-white/30" />
                  <div className="flex gap-2">
                    <input value={id} onChange={(e) => setId(e.target.value)} placeholder="id (from the URL)"
                      className="h-9 min-w-0 flex-1 rounded-lg border border-line2 bg-white/[0.03] px-3 text-sm text-fg outline-none focus:border-white/30" />
                    <input value={branch} onChange={(e) => setBranch(e.target.value)} placeholder="main"
                      className="h-9 w-28 rounded-lg border border-line2 bg-white/[0.03] px-3 text-sm text-fg outline-none focus:border-white/30" />
                    <Button primary disabled={!url.trim() || busy} onClick={doImport}>{busy ? 'Cloning…' : 'Import'}</Button>
                  </div>
                  <div className="text-2xs text-dim">Cloned on the server with its submodules into repos/&lt;id&gt;. No token in the URL: private repos use the server's git credentials or SSH key.</div>
                  {err && <div className="text-xs text-[#f87171]" data-testid="import-error">{err}</div>}
                </div>
              </Section>
            )}
          </div>
        </div>
      )}
    </>
  );
}

/** SPEC §4.13: the user's Anthropic API key. The input is masked, sent once with the passcode session, then cleared. */
function ApiKeySettings() {
  const asApprover = useStore((s) => s.asApprover);
  const say = useStore((s) => s.say);
  const [st, setSt] = useState<SecretsStatus | null>(null);
  const [editing, setEditing] = useState(false);
  const [key, setKey] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => { fetchSecrets().then(setSt, (e) => setErr((e as Error).message)); }, []);
  // errors other than "needs the passcode" are shown here: asApprover asks again only for that one
  const guarded = (run: () => Promise<void>) => async () => {
    try { await run(); } catch (e) { if (e instanceof NeedPasscode) throw e; setErr(String((e as Error).message ?? e)); }
  };
  const save = () => {
    if (!key.trim()) return;
    setErr('');
    asApprover(guarded(async () => {
      setSt(await putAnthropicKey(key.trim()));
      setKey(''); setEditing(false);
      say('API key saved');
    }), 'The API key needs the passcode');
  };
  const remove = () => {
    setErr('');
    asApprover(guarded(async () => {
      setSt(await deleteAnthropicKey());
      say('API key removed');
    }), 'The API key needs the passcode');
  };
  const cancel = () => { setKey(''); setEditing(false); setErr(''); };
  return (
    <Section title="Settings">
      <div data-testid="settings-apikey" data-set={st ? (st.anthropicKey ? '1' : '0') : ''}>
        <KV k="API key">
          {!st ? <span className="text-dim">…</span> : st.anthropicKey
            ? <span data-testid="apikey-status">Anthropic key set <span className="font-mono text-dim">····{st.last4}</span></span>
            : <span data-testid="apikey-status" className="text-dim">not set</span>}
        </KV>
        {editing ? (
          <form className="mt-1 flex gap-2" onSubmit={(e) => { e.preventDefault(); save(); }} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel(); } }}>
            <input type="password" autoFocus autoComplete="off" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)} placeholder="sk-ant-…"
              aria-label="Anthropic API key" data-testid="apikey-input"
              className="h-10 min-w-0 flex-1 rounded-lg border border-line2 bg-white/[0.03] px-3 font-mono text-sm text-fg outline-none focus:border-white/30 md:h-9" />
            <Button primary type="submit" disabled={!key.trim()} data-testid="apikey-save">Save</Button>
            <Button type="button" onClick={cancel}>Cancel</Button>
          </form>
        ) : (
          <div className="mt-1 flex gap-2">
            <Button onClick={() => setEditing(true)} disabled={!st} data-testid="apikey-set">{st?.anthropicKey ? 'Replace' : 'Set key'}</Button>
            {st?.anthropicKey && <Button onClick={remove} data-testid="apikey-remove">Remove</Button>}
          </div>
        )}
        <div className="mt-1.5 text-2xs text-dim">Your own key: the director and its agents run on it. Kept only in the hub's data dir, never in git or logs, never shown again. Needs the passcode.</div>
        {err && <div role="alert" className="mt-1 text-xs text-[#f87171]" data-testid="apikey-error">{err}</div>}
      </div>
    </Section>
  );
}
