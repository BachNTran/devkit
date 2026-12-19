// Change digest since last visit (WI-0013): the digest is the difference between two fingerprints.
import { describe, expect, it } from 'vitest';
import { digest, snapshot } from './away';
import { fixture } from './test/fixture';

describe('away digest', () => {
  it('nothing changed: no lines', () => {
    const m = fixture();
    expect(digest(snapshot(m), m)).toEqual([]);
  });

  it('lists changed blocks, README edits, new and moved items, questions, reports and resolved feedback', () => {
    const m = fixture();
    const prev = snapshot(m);
    prev.nodes['fw.drv.sht3x|runtime|crc'] = 'old';
    prev.readmes['fw.drv.sht3x'] = 'old';
    prev.items['WI-0001'] = { s: 'planned', n: 3 };
    delete prev.items['WI-0010'];
    prev.feedback['FB-20261217-9b2e'] = 'open';
    const lines = digest(prev, m);
    const kinds = lines.map((l) => l.kind);
    expect(new Set(kinds)).toEqual(new Set(['doc', 'blocks', 'item', 'report', 'feedback']));
    expect(lines.find((l) => l.kind === 'blocks')!.go).toEqual({ module: 'fw.drv.sht3x', facet: 'runtime', select: 'crc' });
    expect(lines.find((l) => l.key === 's:WI-0001')!.text).toBe('WI-0001 planned → in progress');
    expect(lines.find((l) => l.kind === 'report')!.files).toHaveLength(3);
    expect(lines.find((l) => l.key === 'i:WI-0010')!.sub).toContain('asked on fw.drv.sht3x');
  });

  it('a new module is one line, not one per block', () => {
    const m = fixture();
    const prev = snapshot(m);
    delete prev.modules['viewer'];
    for (const k of Object.keys(prev.nodes)) if (k.startsWith('viewer|')) delete prev.nodes[k];
    const lines = digest(prev, m);
    expect(lines.filter((l) => l.go && 'module' in l.go && l.go.module === 'viewer').map((l) => l.kind)).toEqual(['module']);
  });

  it('derived facets are left out of the fingerprint', () => {
    const m = fixture();
    const s = snapshot(m);
    const derived = Object.values(m.modules).flatMap((x) => x.facets.filter((f) => f.derived).map((f) => `${x.id}|${f.id}|`));
    expect(Object.keys(s.nodes).some((k) => derived.some((d) => k.startsWith(d)))).toBe(false);
  });
});
