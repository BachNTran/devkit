// Block sizes (no canvas in tests: text width falls back to 7 px per character).
import { describe, expect, it } from 'vitest';
import type { NodeView } from '../types';
import { kindOf, middleEllipsis, sizeOf, splitIdLabel, wrapCount, F_LABEL } from './measure';

const n = (kind: string, label: string, extra: Partial<NodeView> = {}): NodeView => ({ id: 'x', kind, label, hash: '', review: 'n/a', ...extra });

describe('measure', () => {
  it('splits an id-like token from a label', () => {
    expect(splitIdLabel('SHT3X-REQ-001 Soft reset')).toEqual({ id: 'SHT3X-REQ-001', rest: 'Soft reset' });
    expect(splitIdLabel('Plain label')).toEqual({ id: '', rest: 'Plain label' });
    expect(splitIdLabel('WI-0001: Fix it', 'WI-0001')).toEqual({ id: 'WI-0001', rest: ': Fix it' });
  });

  it('unknown kinds are drawn as steps', () => {
    expect(kindOf(n('banana', 'x'))).toBe('step');
    expect(kindOf(n('decision', 'x'))).toBe('decision');
  });

  it('longer labels wrap and grow the block, within its bounds', () => {
    const short = sizeOf(n('step', 'Go'));
    const long = sizeOf(n('step', 'A much longer label that needs to wrap over several lines here'));
    expect(short.lines).toBe(1);
    expect(long.lines).toBeGreaterThan(1);
    expect(long.lines).toBeLessThanOrEqual(3);
    expect(long.w).toBeGreaterThanOrEqual(short.w);
    expect(long.h).toBeGreaterThan(short.h);
    expect(wrapCount('a b c', F_LABEL, 1000)).toBe(1);
  });

  it('a diamond needs more room than a box for the same label', () => {
    const label = 'Both CRCs valid?';
    expect(sizeOf(n('decision', label)).w).toBeGreaterThan(sizeOf(n('step', label)).w);
  });

  it('system cards grow by one row per row of data', () => {
    const base = n('module', 'Driver', { data: { provides: [], requires: [], tests: { pass: 0, total: 0 } } });
    const rich = n('module', 'Driver', { data: { provides: ['i2c'], requires: ['tick'], tests: { pass: 1, total: 2 } } });
    expect(sizeOf(rich).h - sizeOf(base).h).toBe(6 + 3 * 16);
  });

  it('middle ellipsis keeps both ends', () => {
    const s = middleEllipsis('core/drivers/sht3x/src/sht3x_crc.c', F_LABEL, 120);
    expect(s.startsWith('core')).toBe(true);
    expect(s.endsWith('.c')).toBe(true);
    expect(s).toContain('…');
  });
});
