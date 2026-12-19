// Text measurement + per-kind node sizing. The node components render with the
// SAME fonts, widths and line clamps, so ELK's boxes and the DOM agree and text
// never overflows its block.
import type { NodeView } from '../types';
import { NODE_KINDS } from '../../../contract/index.ts';
import { lookOf, shapePad } from './shapes';

export const SANS = 'ui-sans-serif, Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
export const MONO = 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace';

let ctx: CanvasRenderingContext2D | null = null;
function c2d() {
  if (!ctx && typeof document !== 'undefined') ctx = document.createElement('canvas').getContext('2d');
  return ctx;
}

const cache = new Map<string, number>();
export function textWidth(text: string, font: string): number {
  const k = font + '|' + text;
  const hit = cache.get(k);
  if (hit !== undefined) return hit;
  const c = c2d();
  let w: number;
  if (c) {
    c.font = font;
    w = c.measureText(text).width;
  } else {
    w = text.length * 7;
  }
  // a little slack so DOM sub-pixel differences never force an extra wrap
  w = Math.ceil(w * 1.03 + 1);
  if (cache.size > 5000) cache.clear();
  cache.set(k, w);
  return w;
}

function rawWidth(text: string, font: string): number {
  const k = 'r|' + font + '|' + text;
  const hit = cache.get(k);
  if (hit !== undefined) return hit;
  const c = c2d();
  let w = text.length * 7;
  if (c) {
    c.font = font;
    w = c.measureText(text).width;
  }
  if (cache.size > 5000) cache.clear();
  cache.set(k, w);
  return w;
}

/** Greedy word wrap measured on whole candidate lines (like the browser does);
 *  over-long tokens break at characters (CSS overflow-wrap:anywhere). */
export function wrapCount(text: string, font: string, maxW: number): number {
  const words = text.split(/\s+/).filter(Boolean);
  if (!words.length) return 1;
  const fits = (s: string) => rawWidth(s, font) * 1.02 + 1 <= maxW;
  let lines = 1;
  let cur = '';
  for (const w of words) {
    const cand = cur ? cur + ' ' + w : w;
    if (fits(cand)) {
      cur = cand;
      continue;
    }
    if (cur) lines++;
    // token alone too long: it breaks across lines
    let rest = w;
    while (!fits(rest) && rest.length > 1) {
      let n = rest.length - 1;
      while (n > 1 && !fits(rest.slice(0, n))) n--;
      lines++;
      rest = rest.slice(n);
    }
    cur = rest;
  }
  return lines;
}

/** "a/very/long/path/file.c" -> "a/very/…/file.c" fitting maxW. */
export function middleEllipsis(text: string, font: string, maxW: number): string {
  if (textWidth(text, font) <= maxW) return text;
  let lo = 0;
  let hi = text.length;
  let best = '…';
  while (lo <= hi) {
    const keep = (lo + hi) >> 1;
    const head = Math.ceil(keep * 0.4);
    const tail = keep - head;
    const s = text.slice(0, head) + '…' + text.slice(text.length - tail);
    if (textWidth(s, font) <= maxW) {
      best = s;
      lo = keep + 1;
    } else hi = keep - 1;
  }
  return best;
}

export const F_LABEL = `500 12.5px ${SANS}`;
export const F_TITLE = `600 13px ${SANS}`;
export const F_SMALL = `500 11.5px ${SANS}`;
export const F_MONO = `500 11.5px ${MONO}`;
export const F_MONO_S = `500 11px ${MONO}`;
export const LH = 18;

export interface Box { w: number; h: number; lines: number }

function adaptive(text: string, font: string, padX: number, extra: number, minW: number, maxW: number, maxLines: number, lh = LH, padY = 10): Box {
  const inner = maxW - 2 * padX - extra;
  const single = rawWidth(text, font) * 1.02 + 2;
  const lines = Math.min(maxLines, wrapCount(text, font, inner));
  const w = lines > 1 ? maxW : Math.max(minW, Math.min(maxW, single + 2 * padX + extra));
  return { w: Math.round(w), h: Math.round(2 * padY + lines * lh), lines };
}

/** Split "SHT3X-REQ-001 Soft reset" into id + rest when the label starts with an id-like token. */
export function splitIdLabel(label: string, id?: string): { id: string; rest: string } {
  if (id && label.startsWith(id)) return { id, rest: label.slice(id.length).trim() };
  const m = /^([A-Z][A-Z0-9]*(?:[-_.][A-Z0-9]+)+)\s+(.*)$/.exec(label);
  if (m) return { id: m[1], rest: m[2] };
  return { id: id ?? '', rest: label };
}

/** The standard node kinds (from the facet schema, through the contract); others are drawn as steps. */
export const KNOWN: ReadonlySet<string> = new Set(NODE_KINDS);
export const kindOf = (n: NodeView) => (KNOWN.has(n.kind) ? n.kind : 'step');

export function sizeOf(n: NodeView, compact = false): Box {
  const k = kindOf(n);
  const W = (w: number) => (compact ? Math.round(w * 0.88) : w);
  const L = n.label || n.id;
  const look = lookOf(n);
  if (look.shape) {
    // DIA-11: an SVG shape around the label; diamonds, clouds and circles need more room
    const p = shapePad(look.shape);
    const icon = look.icon || look.shape === 'actor' ? 19 : 0;
    const inner = p.maxW - 2 * p.x - icon;
    const lines = Math.min(3, wrapCount(L, F_LABEL, inner));
    const single = rawWidth(L, F_LABEL) * 1.02 + 2;
    const w = lines > 1 ? p.maxW : Math.max(p.minW, Math.min(p.maxW, single + 2 * p.x + icon));
    return { w: Math.round(w), h: Math.round(p.top + p.bottom + lines * LH), lines };
  }
  switch (k) {
    case 'start':
    case 'end':
      return adaptive(L, F_LABEL, 16, 18, 96, 210, 2, LH, 8);
    case 'step':
      return adaptive(L, F_LABEL, 14, 0, 120, 224, 3);
    case 'task':
      return adaptive(L, F_LABEL, 12, 22, 140, 236, 3);
    case 'event':
      return adaptive(L, F_SMALL, 10, 18, 72, 180, 2, 16, 6);
    case 'state':
      return adaptive(L, F_LABEL, 18, 0, 110, 216, 3, LH, 11);
    case 'interface':
      return adaptive(L, F_MONO, 12, 21, 110, 228, 2, 16, 9);
    case 'actor':
      return adaptive(L, F_LABEL, 12, 30, 110, 200, 2);
    case 'tool': {
      const lines = Math.min(3, wrapCount(L, F_MONO, W(264) - 24 - 22));
      return { w: W(264), h: 20 + lines * 16, lines };
    }
    case 'artifact':
      return { w: W(264), h: n.group ? 38 : 50, lines: 1 };
    case 'requirement':
    case 'test': {
      const { rest } = splitIdLabel(L, typeof n.data?.id === 'string' ? (n.data.id as string) : undefined);
      const lines = rest ? Math.min(2, wrapCount(rest, F_LABEL, W(248) - 28)) : 0;
      return { w: W(248), h: 12 + 16 + (lines ? 3 + lines * LH : 0) + 12, lines };
    }
    case 'module': {
      const d = n.data as { provides?: unknown; requires?: unknown[]; implements?: unknown[]; tests?: { total: number }; version?: string } | undefined;
      const sys = d && Array.isArray(d.provides) && Array.isArray(d.requires) && d.tests;
      const rows = sys ? [(d.provides as unknown[]).length + (d.implements?.length ?? 0), d.requires!.length, d.tests!.total].filter(Boolean).length : 0;
      const lines = Math.min(2, wrapCount(L, F_TITLE, W(248) - 14 - 12 - 2 - (d?.version ? 44 : 0)));
      return { w: W(248), h: 14 + lines * LH + (rows ? 6 + rows * 16 : 0) + 10 + 20 + 12, lines };
    }
    case 'workitem': {
      const lines = Math.min(2, wrapCount(L, F_LABEL, W(256) - 28));
      return { w: W(256), h: 12 + 20 + 6 + lines * LH + 6 + 16 + 12, lines };
    }
    case 'release': {
      const { rest } = splitIdLabel(L);
      const lines = Math.min(2, wrapCount(rest || L, F_TITLE, W(264) - 28));
      return { w: W(264), h: 12 + 20 + 6 + lines * LH + 12, lines };
    }
    default:
      return adaptive(L, F_LABEL, 14, 0, 120, 224, 3);
  }
}

export function labelSize(text: string) {
  return { w: Math.min(160, textWidth(text, `500 10.5px ${SANS}`) + 14), h: 18 };
}
