// Read-only feedback list (WAY-9), shared by the block and module popups.
import { MessageSquare } from 'lucide-react';
import { useLive } from '../../store';
import type { Feedback } from '../../types';
import { relTime } from '../../lib/hooks';
import { Section } from '../bits';
import { MadeItems } from '../Chat';

export function FeedbackList({ items, testid, showBlock }: { items: Feedback[]; testid?: string; showBlock?: boolean }) {
  const live = useLive();
  const sorted = [...items].sort((a, b) => (a.status === b.status ? b.at.localeCompare(a.at) : a.status === 'open' ? -1 : 1));
  const open = items.filter((f) => f.status === 'open').length;
  return (
    <Section title={`Feedback · ${open} open`} right={!live ? <span className="text-2xs text-dim">this browser only</span> : undefined}>
      <ul className="space-y-2" data-testid={testid}>
        {sorted.map((f) => (
          <li key={f.id} className="rounded-lg border border-line px-2.5 py-2" data-status={f.status}>
            <div className="mb-1 flex items-center gap-1.5 text-2xs text-dim">
              <MessageSquare size={11} className={f.status === 'open' ? 'text-[#5eead4]' : 'text-dim'} />
              <span className={f.status === 'open' ? 'text-[#5eead4]' : 'text-mute'}>{f.status}</span>
              <span>· {f.by}{showBlock && f.block ? ` · ${f.block}` : ''}</span>
              <span className="ml-auto">{relTime(f.at)}</span>
            </div>
            <div className={`whitespace-pre-wrap text-sm [overflow-wrap:anywhere] ${f.status === 'open' ? 'text-fg/90' : 'text-mute'}`}>{f.text}</div>
            {f.resolution && <div className="mt-1.5 border-l-2 border-[#a3e635]/50 pl-2 text-xs text-mute">{f.resolution}{f.resolved_by ? ` — ${f.resolved_by}` : ''}</div>}
            <MadeItems source={`feedback:${f.id}`} />
          </li>
        ))}
      </ul>
    </Section>
  );
}
