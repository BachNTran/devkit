// DIA-11: many shapes, like draw.io. The fixed sets come from the facet schema through the contract
// (WI-0038); the maps below are typed by them, so a value added to the schema fails the build until drawn.
import {
  Clock, Zap, Plug, FileText, Terminal, BookOpen, User, Bot, Lock, Database, Cpu, Radio, Cloud, Bell, Settings,
  Shield, Bug, Globe, Timer, Flag, Package, type LucideIcon,
} from 'lucide-react';
import type { NodeView } from '../types';
import { NODE_ACCENTS, NODE_ICONS, NODE_SHAPES } from '../../../contract/index.ts';

export const SHAPES = NODE_SHAPES;
export type Shape = (typeof NODE_SHAPES)[number];
export type Accent = (typeof NODE_ACCENTS)[number];
export type IconName = (typeof NODE_ICONS)[number];

export const ACCENT: Record<Accent, string> = {
  default: '', teal: '#5eead4', lime: '#a3e635', amber: '#f2b450', sand: '#d8c79a', red: '#e0736b', grey: '#93a299',
};

export const ICONS: Record<IconName, LucideIcon | null> = {
  none: null, clock: Clock, zap: Zap, plug: Plug, file: FileText, terminal: Terminal, book: BookOpen, user: User, bot: Bot,
  lock: Lock, database: Database, cpu: Cpu, radio: Radio, cloud: Cloud, bell: Bell, gear: Settings, shield: Shield, bug: Bug,
  globe: Globe, timer: Timer, flag: Flag, package: Package,
};

/** Kinds drawn as an SVG shape by default (the others keep their card bodies). */
export const KIND_SHAPE: Record<string, { shape: Shape; icon?: IconName; accent?: Accent }> = {
  decision: { shape: 'diamond' },
  store: { shape: 'cylinder' },
  data: { shape: 'parallelogram' },
  doc: { shape: 'document', icon: 'book' },
  note: { shape: 'note' },
  isr: { shape: 'hexagon', icon: 'zap', accent: 'red' },
  // entry points (MOD-12): the same look as the engine's derived ones (ENTRY_STYLE in engine/src/core/derive.ts)
  task: { shape: 'pill', icon: 'timer', accent: 'teal' },
  hook: { shape: 'hexagon', icon: 'zap', accent: 'amber' },
};

/** Kinds whose card carries rich content: a style only tints them, it never reshapes them. */
const RICH = new Set(['module', 'requirement', 'test', 'workitem', 'release', 'artifact', 'group']);

const isAccent = (s: unknown): s is Accent => typeof s === 'string' && (NODE_ACCENTS as readonly string[]).includes(s);
const isIcon = (s: unknown): s is IconName => typeof s === 'string' && (NODE_ICONS as readonly string[]).includes(s);
const isShape = (s: unknown): s is Shape => typeof s === 'string' && (SHAPES as readonly string[]).includes(s);

export interface Look { shape?: Shape; icon?: LucideIcon | null; accent?: string }

/** How a node looks: its style hint first, then its kind's default shape. Unknown values are ignored. */
export function lookOf(n: NodeView): Look {
  const st = (n.style && typeof n.style === 'object' ? n.style : {}) as { shape?: unknown; accent?: unknown; icon?: unknown };
  const accent = isAccent(st.accent) ? ACCENT[st.accent] || undefined : undefined;
  const icon = isIcon(st.icon) ? ICONS[st.icon] : undefined;
  if (RICH.has(n.kind)) return { accent };
  const def = KIND_SHAPE[n.kind];
  const shape = isShape(st.shape) ? st.shape : def?.shape;
  if (!shape) return { accent, icon };
  return {
    shape,
    icon: icon !== undefined ? icon : def?.icon ? ICONS[def.icon] : undefined,
    accent: accent ?? (def?.accent ? ACCENT[def.accent] : undefined),
  };
}

/** Inner padding a shape needs around its label: [left/right, top, bottom]. */
export function shapePad(s: Shape): { x: number; top: number; bottom: number; minW: number; maxW: number } {
  switch (s) {
    case 'diamond': return { x: 42, top: 18, bottom: 18, minW: 170, maxW: 236 };
    case 'hexagon': return { x: 24, top: 10, bottom: 10, minW: 150, maxW: 236 };
    case 'parallelogram': return { x: 24, top: 10, bottom: 10, minW: 130, maxW: 228 };
    case 'cylinder': return { x: 16, top: 20, bottom: 10, minW: 130, maxW: 216 };
    case 'queue': return { x: 22, top: 10, bottom: 10, minW: 140, maxW: 236 };
    case 'document': return { x: 14, top: 10, bottom: 18, minW: 130, maxW: 236 };
    case 'note': return { x: 14, top: 10, bottom: 10, minW: 140, maxW: 228 };
    case 'cloud': return { x: 30, top: 18, bottom: 18, minW: 160, maxW: 248 };
    case 'circle': return { x: 26, top: 22, bottom: 22, minW: 110, maxW: 190 };
    case 'actor': return { x: 14, top: 10, bottom: 10, minW: 120, maxW: 210 };
    case 'pill': return { x: 18, top: 10, bottom: 10, minW: 110, maxW: 220 };
    default: return { x: 14, top: 10, bottom: 10, minW: 120, maxW: 224 };
  }
}

/** SVG outline of a shape filling w×h (half-pixel inset so the stroke stays inside). */
export function shapePath(s: Shape, W: number, H: number): { d: string; extra?: string } {
  const i = 0.75, w = W - i, h = H - i, x0 = i, y0 = i;
  // corner and lid sizes scale down for small shapes (legend icons)
  const sx = Math.min(16, W * 0.2), px = Math.min(14, W * 0.18), fold = Math.min(12, H * 0.4), ry = Math.min(7, H * 0.22);
  const qx = Math.min(8, W * 0.16), wave = Math.min(8, H * 0.22);
  const rr = (r: number) => `M${x0 + r},${y0} H${w - r} Q${w},${y0} ${w},${y0 + r} V${h - r} Q${w},${h} ${w - r},${h} H${x0 + r} Q${x0},${h} ${x0},${h - r} V${y0 + r} Q${x0},${y0} ${x0 + r},${y0} Z`;
  switch (s) {
    case 'box': return { d: rr(3) };
    case 'rounded': return { d: rr(10) };
    case 'pill':
    case 'actor': return { d: rr(Math.min(H / 2, W / 2) - 1) };
    case 'diamond': return { d: `M${W / 2},${y0} L${w},${H / 2} L${W / 2},${h} L${x0},${H / 2} Z` };
    case 'hexagon': return { d: `M${x0 + sx},${y0} H${w - sx} L${w},${H / 2} L${w - sx},${h} H${x0 + sx} L${x0},${H / 2} Z` };
    case 'parallelogram': return { d: `M${x0 + px},${y0} H${w} L${w - px},${h} H${x0} Z` };
    case 'cylinder': {
      return {
        d: `M${x0},${y0 + ry} A${W / 2},${ry} 0 0 1 ${w},${y0 + ry} V${h - ry} A${W / 2},${ry} 0 0 1 ${x0},${h - ry} Z`,
        extra: `M${x0},${y0 + ry} A${W / 2},${ry} 0 0 0 ${w},${y0 + ry}`,
      };
    }
    case 'queue': {
      const rx = qx;
      return {
        d: `M${x0 + rx},${y0} H${w - rx} A${rx},${H / 2} 0 0 1 ${w - rx},${h} H${x0 + rx} A${rx},${H / 2} 0 0 1 ${x0 + rx},${y0} Z`,
        extra: `M${w - rx},${y0} A${rx},${H / 2} 0 0 0 ${w - rx},${h}`,
      };
    }
    case 'document': return { d: `M${x0},${y0} H${w} V${h - wave} Q${W * 0.75},${h - 2.1 * wave} ${W / 2},${h - wave} T${x0},${h - wave} Z` };
    case 'note': return { d: `M${x0},${y0} H${w - fold} L${w},${y0 + fold} V${h} H${x0} Z`, extra: `M${w - fold},${y0} V${y0 + fold} H${w}` };
    case 'cloud': return {
      d: `M${W * 0.24},${h} C${W * 0.04},${h} ${x0},${H * 0.58} ${W * 0.15},${H * 0.44} C${W * 0.1},${H * 0.12} ${W * 0.4},${y0} ${W * 0.53},${H * 0.18}`
        + ` C${W * 0.64},${y0} ${W * 0.92},${H * 0.08} ${W * 0.88},${H * 0.4} C${w},${H * 0.46} ${w},${h} ${W * 0.78},${h} Z`,
    };
    case 'circle': return { d: `M${x0},${H / 2} A${(W - 2 * i) / 2},${(H - 2 * i) / 2} 0 1 0 ${w},${H / 2} A${(W - 2 * i) / 2},${(H - 2 * i) / 2} 0 1 0 ${x0},${H / 2} Z` };
  }
}
