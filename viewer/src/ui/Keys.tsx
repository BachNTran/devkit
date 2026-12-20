// DIA-19 (WI-0049): `?` shows every key; WI-0062: a hint bar under the canvas shows the keys for the selected block,
// each also a button, so the right-click menu is rarely needed. Both read the one command list (lib/commands).
import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { useStore } from '../store';
import { buildCommands, type Command, type Group } from '../lib/commands';
import { useIsPhone } from '../lib/hooks';
import { IconButton, Kbd } from './bits';

const ORDER: Group[] = ['Block', 'Navigate', 'Pages', 'Panels'];

function Keys({ keys }: { keys: string[] }) {
  return (
    <span className="flex shrink-0 items-center gap-1">
      {keys.map((k, i) => (
        <span key={k} className="flex items-center gap-1">
          {i > 0 && <span className="text-2xs text-dim">or</span>}
          {k.split(' ').map((p, j) => <Kbd key={j}>{p}</Kbd>)}
        </span>
      ))}
    </span>
  );
}

/** Re-read the commands whenever the store changes (selection, view, panels). */
function useCommands(all = false): Command[] {
  const [, tick] = useState(0);
  useEffect(() => useStore.subscribe(() => tick((n) => n + 1)), []);
  return buildCommands(all);
}

export function KeyHelp() {
  const open = useStore((s) => s.keys);
  const set = useStore((s) => s.set);
  const cmds = useCommands(true);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[78] grid place-items-center bg-black/55 p-4" onPointerDown={(e) => { if (e.target === e.currentTarget) set({ keys: false }); }}>
      <div role="dialog" aria-modal="true" aria-label="Keyboard keys" data-testid="key-help" className="max-h-[86vh] w-[min(720px,100%)] overflow-auto rounded-2xl border border-line2 bg-s2 shadow-pop">
        <div className="flex items-center gap-2 border-b border-line px-4 py-3">
          <span className="text-sm font-medium text-fg">Keys</span>
          <span className="text-xs text-dim">vim-style; everything is also in <Kbd>/</Kbd></span>
          <IconButton label="Close" className="ml-auto -mr-1" onClick={() => set({ keys: false })}><X size={14} /></IconButton>
        </div>
        <div className="grid gap-x-6 gap-y-4 p-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          {ORDER.map((g) => {
            const list = cmds.filter((c) => c.group === g && c.keys?.length);
            if (!list.length) return null;
            return (
              <section key={g} data-group={g} className="min-w-0">
                <h3 className="mb-1.5 text-2xs font-medium uppercase tracking-[0.08em] text-dim">{g === 'Block' ? 'Selected block' : g}</h3>
                <ul className="grid gap-0.5">
                  {list.map((c) => (
                    <li key={c.id} className="flex min-h-[28px] items-center gap-3 text-sm text-fg/90" data-key-cmd={c.id}>
                      <span className="min-w-0 flex-1 truncate" title={c.title}>{c.short ?? c.title}</span>
                      <Keys keys={c.keys!} />
                    </li>
                  ))}
                  {g === 'Navigate' && <li className="flex min-h-[28px] items-center gap-3 text-sm text-fg/90"><span className="flex-1">Close, deselect</span><Kbd>Esc</Kbd></li>}
                </ul>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/** Under the canvas: the keys for what is selected (or for the view), each a button. Desktop only (phones have no keys). */
export function HintBar() {
  const phone = useIsPhone();
  const page = useStore((s) => s.page);
  const selected = useStore((s) => s.selected);
  const cmds = useCommands();
  const live = useStore((s) => s.live);
  const approver = useStore((s) => s.approver);
  if (phone || page) return null;
  const pick = selected ? ['open', 'approve', 'unapprove', 'request', 'feedback', 'next', 'menu'] : ['next', 'request', 'note', 'search'];
  const list = pick.map((id) => cmds.find((c) => c.id === id)).filter(Boolean) as Command[];
  const short: Record<string, string> = {
    open: 'Open', approve: 'Approve', unapprove: 'Revert approval', request: 'Request work', feedback: 'Feedback',
    next: selected ? 'Next' : 'Select a block', menu: 'More', note: 'Note', search: 'Search',
  };
  return (
    <div className="pointer-events-none absolute bottom-3 left-[60px] right-4 z-10 flex justify-center" data-testid="hint-bar">
      <div className="fx-tools pointer-events-auto max-w-full overflow-x-auto no-scrollbar" role="toolbar" aria-label={selected ? 'Actions on the selected block' : 'Keys'}>
        {list.map((c) => (
          <button key={c.id} onClick={c.run} data-hint={c.id} title={c.title}
            className={`flex shrink-0 items-center gap-1.5 px-2 text-xs ${c.id === 'approve' ? 'text-[#a3e635]' : c.id === 'unapprove' ? 'text-[#f2b450]' : 'text-mute'}`}>
            <Kbd>{c.keys![0]}</Kbd>{short[c.id]}
          </button>
        ))}
        {live && !approver && list.some((c) => c.id === 'approve' || c.id === 'unapprove') && (
          <span data-hint="passcode" className="flex shrink-0 items-center px-2 text-2xs text-dim">approve needs passcode</span>
        )}
        <button onClick={() => useStore.getState().set({ keys: true })} data-hint="keys" title="Show all keys" className="flex shrink-0 items-center gap-1.5 px-2 text-xs text-mute">
          <Kbd>?</Kbd>All keys
        </button>
      </div>
    </div>
  );
}
