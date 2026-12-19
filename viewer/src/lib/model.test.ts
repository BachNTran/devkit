// The model index: hash slugs, views, drill targets, entity lookups.
import { describe, expect, it } from 'vitest';
import { drillTarget, findNodeFor, indexModel, slug } from './model';
import { score } from './fuzzy';
import { fixture } from './test/fixture';

describe('model index', () => {
  const ix = indexModel(fixture());

  it('slugs are plain and round-trip to views', () => {
    expect(slug('fw.drv.sht3x')).toBe('fw-drv-sht3x');
    const s = ix.viewSlug('fw.drv.sht3x', 'runtime');
    expect(s).toBe('fw-drv-sht3x--runtime');
    expect(ix.fromSlug(s)).toEqual({ module: 'fw.drv.sht3x', facet: 'runtime' });
    expect(ix.fromSlug('nope')).toBeNull();
    expect(ix.viewSlug('thermo.docs', '')).toBe('thermo-docs--none');
  });

  it('resolves a module to its default facet and walks the path from the root', () => {
    expect(ix.resolveView('fw.drv.sht3x')).toEqual({ module: 'fw.drv.sht3x', facet: 'runtime' });
    expect(ix.path('fw.drv.sht3x').map((m) => m.id)).toEqual(['workspace', 'fw-platform', 'fw.drivers', 'fw.drv.sht3x']);
  });

  it('drill targets: a module node opens its module; a missing module says why', () => {
    const f = ix.facet('thermo-alarm', 'runtime')!;
    const sensor = f.nodes.find((n) => n.id === 'sensor')!;
    expect(drillTarget(ix, sensor, 'thermo-alarm').view).toEqual({ module: 'fw.drv.sht3x', facet: 'runtime' });
    expect(drillTarget(ix, { ...sensor, facet: undefined, module: 'gone' }, 'thermo-alarm').reason).toMatch(/not in this model/);
    expect(drillTarget(ix, f.nodes.find((n) => n.id === 'valid')!, 'thermo-alarm').view).toBeNull();
  });

  it('finds the node standing for an entity, and owners of requirements and tests', () => {
    expect(findNodeFor(ix.facet('fw.drv.sht3x', 'requirements'), 'SHT3X-REQ-003')?.id).toMatch(/SHT3X-REQ-003/);
    expect(ix.reqOwner.get('SHT3X-REQ-003')).toBe('fw.drv.sht3x');
    expect(ix.workItem('WI-0001')?.title).toMatch(/CRC/);
  });

  it('fuzzy score: substrings beat initials; no match is -1', () => {
    expect(score('sht', 'SHT3x driver')).toBeGreaterThan(score('sd', 'SHT3x driver'));
    expect(score('zzz', 'SHT3x driver')).toBe(-1);
  });
});
