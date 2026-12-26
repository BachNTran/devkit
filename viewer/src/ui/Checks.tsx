// SPEC §4.12 (WI-0076): the run-checks status on the Releases page. The owner asks; the director runs
// tools/check.sh and reports with `devkit checks done`; this line shows the last result and any waiting
// request. Live only: a static page has no engine to ask.
import { useEffect, useState } from 'react';
import { FlaskConical } from 'lucide-react';
import { useLive } from '../store';
import { fetchChecks, watchChecks } from '../lib/source';
import { runChecks } from '../lib/commands';
import { relTime } from '../lib/hooks';
import type { ChecksFeed } from '../types';

export function ChecksStatus() {
  const live = useLive();
  const [feed, setFeed] = useState<ChecksFeed | null>(null);
  useEffect(() => watchChecks(setFeed), []);
  if (!live) return null;
  const last = feed?.last?.done;
  const waiting = feed?.pending[0];
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-line px-3 py-2 text-sm" data-testid="checks-status"
      data-result={last?.result ?? 'none'} data-pending={feed?.pending.length ?? 0}>
      <FlaskConical size={14} className="shrink-0 text-dim" aria-hidden />
      <span className="text-fg">Checks</span>
      {last ? (
        <span className="min-w-0 truncate" data-testid="checks-last" title={last.summary ?? ''}>
          <span style={{ color: last.result === 'pass' ? '#34d399' : '#f87171' }}>{last.result === 'pass' ? 'passed' : 'failed'}</span>
          <span className="text-dim"> {relTime(last.at)}{last.summary ? ` · ${last.summary}` : ''}</span>
        </span>
      ) : <span className="text-dim" data-testid="checks-last">{feed ? 'no result yet' : '…'}</span>}
      {waiting && <span className="text-2xs text-[#fbbf24]" data-testid="checks-waiting">waiting for the director since {relTime(waiting.at)}</span>}
      <button type="button" onClick={() => runChecks().then(fetchChecks).then((f) => f && setFeed(f))} disabled={!!waiting} data-testid="checks-run"
        className="ml-auto inline-flex min-h-[36px] items-center rounded-lg border border-line2 bg-white/[0.03] px-3 text-xs text-fg hover:bg-white/[0.07] disabled:opacity-40">
        Run checks
      </button>
    </div>
  );
}
