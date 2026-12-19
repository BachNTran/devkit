import { memo, useState, type ReactNode, type ButtonHTMLAttributes } from 'react';
import { Boxes, ChevronRight, Copy, Layers, Shuffle } from 'lucide-react';
import { ORIGIN, type Origin } from '../lib/origin';
import { renderMarkdown } from '../lib/md';
import { layerColor, statusColor, statusLabel } from '../lib/theme';
import { copyText } from '../lib/hooks';
import { shortHash } from '../lib/model';
import { useStore } from '../store';

export function Dot({ c, size = 7 }: { c: string; size?: number }) {
  return <span className="inline-block shrink-0 rounded-full" style={{ width: size, height: size, background: c }} />;
}

export function Chip({ children, c, mono, className = '' }: { children: ReactNode; c?: string; mono?: boolean; className?: string }) {
  return (
    <span
      className={`inline-flex h-[20px] items-center gap-1 whitespace-nowrap rounded-md border px-1.5 text-2xs ${mono ? 'font-mono' : ''} ${className}`}
      style={c ? { borderColor: `${c}40`, color: c, background: `${c}12` } : { borderColor: 'rgba(255,255,255,0.09)', color: '#a3b3a8' }}
    >
      {children}
    </span>
  );
}

export function LayerChip({ layer }: { layer: string }) {
  const c = layerColor(layer);
  return (
    <Chip c={c}>
      <Dot c={c} size={5} />
      {layer}
    </Chip>
  );
}

export function StatusBadge({ status, testid }: { status?: string; testid?: string }) {
  if (!status) return null;
  const c = statusColor(status);
  return (
    <span data-testid={testid} className="inline-flex h-[20px] items-center gap-1.5 whitespace-nowrap rounded-full border border-line px-2 text-2xs text-fg/90">
      <Dot c={c} size={6} />
      {statusLabel(status)}
    </span>
  );
}

export function IconButton({ children, label, className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      aria-label={label}
      title={label}
      className={`grid h-10 w-10 shrink-0 place-items-center rounded-lg text-mute transition-colors hover:bg-white/[0.06] hover:text-fg focus-visible:outline focus-visible:outline-1 focus-visible:outline-accent md:h-8 md:w-8 ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}

export function Button({ children, primary, className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { primary?: boolean }) {
  return (
    <button
      className={`inline-flex h-10 items-center justify-center gap-1.5 rounded-lg px-3.5 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 md:h-8 ${
        primary ? 'bg-fg text-bg hover:bg-white' : 'border border-line2 bg-white/[0.03] text-fg hover:bg-white/[0.07]'
      } ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}

export const Md = memo(function Md({ src, className = '' }: { src?: string; className?: string }) {
  if (!src) return null;
  return <div className={`fx-md ${className}`} dangerouslySetInnerHTML={{ __html: renderMarkdown(src) }} />;
});

export function HashButton({ hash, full }: { hash?: string; full?: boolean }) {
  const say = useStore((s) => s.say);
  if (!hash) return null;
  return (
    <button
      className="inline-flex h-[22px] items-center gap-1 rounded-md px-1.5 font-mono text-2xs text-mute transition-colors hover:bg-white/[0.06] hover:text-fg"
      title={`${hash} — tap to copy`}
      data-testid="hash"
      onClick={async (e) => {
        e.stopPropagation();
        const ok = await copyText(hash);
        say(ok ? 'Hash copied' : 'Copy not available here', ok ? 'ok' : 'warn');
      }}
    >
      {full ? hash.replace(/^sha256:/, '').slice(0, 16) : shortHash(hash)}
      <Copy size={10} className="opacity-60" />
    </button>
  );
}

/** A titled block of information (flat). `fold`: detail behind one click (DIA-17); the header is then a clickable row. */
export function Section({ title, children, right, fold, testid }: { title: string; children: ReactNode; right?: ReactNode; fold?: boolean; testid?: string }) {
  const [open, setOpen] = useState(false);
  if (fold)
    return (
      <section className="border-t border-line px-2 py-1.5 first:border-t-0" data-testid={testid} data-open={open ? '1' : '0'}>
        <div className="flex items-center gap-2">
          <button onClick={() => setOpen(!open)} aria-expanded={open} className="fx-row flex min-h-[40px] min-w-0 flex-1 items-center gap-2 px-2 text-left md:min-h-[34px]" data-testid={testid ? `${testid}-toggle` : undefined}>
            <ChevronRight size={13} className={`shrink-0 text-dim transition-transform ${open ? 'rotate-90' : ''}`} />
            <h3 className="text-2xs font-medium uppercase tracking-[0.08em] text-mute">{title}</h3>
          </button>
          {right && <div className="shrink-0 pr-2">{right}</div>}
        </div>
        {open && <div className="px-2 pb-2 pt-1.5">{children}</div>}
      </section>
    );
  return (
    <section className="border-t border-line px-4 py-3.5 first:border-t-0">
      <div className="mb-2 flex items-center gap-2">
        <h3 className="text-2xs font-medium uppercase tracking-[0.08em] text-dim">{title}</h3>
        <div className="ml-auto">{right}</div>
      </div>
      {children}
    </section>
  );
}

export function KV({ k, children }: { k: string; children: ReactNode }) {
  return (
    <div className="flex min-h-[26px] items-baseline gap-3 py-[3px] text-sm">
      <div className="w-[76px] shrink-0 text-xs text-dim">{k}</div>
      <div className="min-w-0 flex-1 text-fg/90 [overflow-wrap:anywhere]">{children}</div>
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded border border-line2 px-1 font-mono text-[10px] text-mute">{children}</kbd>;
}

/** The Dev Kit mark and name (top bar, drawer). */
export function Mark() {
  return (
    <div className="flex items-center gap-2 pr-1">
      <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden>
        <rect x="1" y="1" width="16" height="16" rx="4.5" fill="none" stroke="#f0f5f1" strokeWidth="1.4" />
        <rect x="5" y="5" width="8" height="8" rx="2" fill="#5eead4" />
      </svg>
      <span className="text-[13px] font-semibold tracking-tight text-fg">Dev Kit</span>
    </div>
  );
}

/** DIA-18: the dev kit or the content, always as a word with its own icon and colour. */
export function OriginBadge({ o }: { o?: Origin }) {
  if (!o || o === 'workspace') return null;
  const { label, c } = ORIGIN[o];
  const I = o === 'devkit' ? Boxes : o === 'content' ? Layers : Shuffle;
  return (
    <span data-origin={o} title={label} aria-label={label}
      className="inline-flex h-[18px] shrink-0 items-center gap-1 whitespace-nowrap rounded-md border px-1.5 text-[10.5px] font-medium leading-none"
      style={{ color: c, borderColor: `${c}55`, background: `${c}12` }}>
      <I size={10} aria-hidden />{label}
    </span>
  );
}
