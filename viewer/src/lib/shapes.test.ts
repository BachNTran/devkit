// DIA-11: kind defaults and style hints from the fixed set (SPEC §3).
import { describe, expect, it } from 'vitest';
import type { NodeView } from '../types';
import { ACCENT, ICONS, KIND_SHAPE, SHAPES, lookOf, shapePad, shapePath } from './shapes';

const n = (kind: string, style?: NodeView['style']): NodeView => ({ id: 'x', kind, label: 'X', hash: '', review: 'n/a', ...(style ? { style } : {}) });

describe('shapes', () => {
  it('kinds get their default shape; plain kinds stay cards', () => {
    expect(lookOf(n('decision')).shape).toBe('diamond');
    expect(lookOf(n('store')).shape).toBe('cylinder');
    expect(lookOf(n('doc'))).toMatchObject({ shape: 'document', icon: ICONS.book });
    expect(lookOf(n('isr')).accent).toBe(ACCENT.red);
    expect(lookOf(n('step')).shape).toBeUndefined();
  });

  it('a style hint overrides shape, accent and icon; unknown values are ignored', () => {
    expect(lookOf(n('step', { shape: 'cloud', accent: 'amber', icon: 'bug' }))).toEqual({ shape: 'cloud', accent: ACCENT.amber, icon: ICONS.bug });
    expect(lookOf(n('step', { shape: 'blob' } as never)).shape).toBeUndefined();
    expect(lookOf(n('decision', { shape: 'blob', icon: 'nope' } as never))).toMatchObject({ shape: 'diamond', icon: undefined });
  });

  it('rich cards take only the accent', () => {
    expect(lookOf(n('module', { shape: 'cloud', accent: 'lime' }))).toEqual({ accent: ACCENT.lime });
  });

  it('every shape has an outline and padding', () => {
    for (const s of SHAPES) {
      expect(shapePath(s, 200, 60).d).toMatch(/^M/);
      expect(shapePad(s).maxW).toBeGreaterThanOrEqual(shapePad(s).minW);
    }
    expect(shapePath('cylinder', 100, 40).extra).toBeDefined();
    expect(Object.values(KIND_SHAPE).every((k) => (SHAPES as readonly string[]).includes(k.shape))).toBe(true);
  });

  it('small outlines (legend icons) keep their corners inside the box', () => {
    const d = shapePath('hexagon', 20, 13).d;
    const xs = [...d.matchAll(/[ML]([\d.]+),/g)].map((m) => Number(m[1]));
    expect(Math.max(...xs)).toBeLessThanOrEqual(20);
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
  });
});
