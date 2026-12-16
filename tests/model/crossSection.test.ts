import { describe, it, expect } from 'vitest';
import { exampleStackup } from '../../src/model/example';
import { buildCrossSection, type CrossSection } from '../../src/model/crossSection';
import { defaultRefs, type Stackup } from '../../src/model/stackup';

function ok(sel: { layerId: string; refAbove: string | null; refBelow: string | null }, s = exampleStackup()): CrossSection {
  const r = buildCrossSection(s, sel);
  if (!r.ok) throw new Error(r.error);
  return r.xs;
}
function withDefaults(layerId: string): CrossSection {
  const s = exampleStackup();
  const d = defaultRefs(s, layerId);
  return ok({ layerId, refAbove: d.above, refBelow: d.below }, s);
}

describe('buildCrossSection', () => {
  it('In5 with default refs: stripline-asymmetric, core below is base', () => {
    const xs = withDefaults('cu5');
    expect(xs.T).toBe(0.018);
    expect(xs.base).toHaveLength(1);
    expect(xs.base[0]).toMatchObject({ t: 0.2, er: 4.35 });
    expect(xs.fill).toEqual({ er: 3.93, tand: 0.02 });
    expect(xs.cover).toHaveLength(1);
    expect(xs.cover[0]).toMatchObject({ t: 0.14, er: 3.93 });
    expect(xs.baseRef).toBe(true);
    expect(xs.coverRef).toBe(true);
    expect(xs.outer).toBe(false);
    expect(xs.topology).toBe('stripline-asymmetric');
    expect(xs.flipped).toBe(false);
  });

  it('In7: base core d7 below, cover prepreg d6', () => {
    const xs = withDefaults('cu7');
    expect(xs.base[0]).toMatchObject({ t: 0.2, er: 4.35 });
    expect(xs.cover[0]).toMatchObject({ t: 0.14, er: 3.93 });
    expect(xs.flipped).toBe(false);
  });

  it('In2: core above is base, flipped', () => {
    const xs = withDefaults('cu2');
    expect(xs.base[0]).toMatchObject({ t: 0.2, er: 4.35 });
    expect(xs.cover[0]).toMatchObject({ t: 0.14, er: 3.93 });
    expect(xs.flipped).toBe(true);
  });

  it('F.Cu with refBelow cu1: microstrip with conformal mask', () => {
    const xs = ok({ layerId: 'cu0', refAbove: null, refBelow: 'cu1' });
    expect(xs.outer).toBe(true);
    expect(xs.T).toBe(0.035);
    expect(xs.base).toHaveLength(1);
    expect(xs.base[0]).toMatchObject({ t: 0.12, er: 4.17 });
    expect(xs.coverMask).toMatchObject({ t: 0.01, er: 3.3 });
    expect(xs.cover).toEqual([]);
    expect(xs.fill).toBeNull();
    expect(xs.baseRef).toBe(true);
    expect(xs.coverRef).toBe(false);
    expect(xs.topology).toBe('microstrip');
    expect(xs.flipped).toBe(false);
  });

  it('B.Cu: base d8 above, flipped, microstrip', () => {
    const xs = ok({ layerId: 'cu9', refAbove: 'cu8', refBelow: null });
    expect(xs.base[0]).toMatchObject({ t: 0.12, er: 4.17 });
    expect(xs.flipped).toBe(true);
    expect(xs.outer).toBe(true);
    expect(xs.topology).toBe('microstrip');
  });

  it('skipped copper becomes a fill slab and a note', () => {
    const xs = ok({ layerId: 'cu5', refAbove: 'cu3', refBelow: 'cu6' });
    expect(xs.cover).toHaveLength(3);
    expect(xs.cover[0]).toMatchObject({ t: 0.14, er: 3.93 });
    expect(xs.cover[1]).toMatchObject({ t: 0.018, er: 3.93 });
    expect(xs.cover[2]).toMatchObject({ t: 0.2, er: 4.35 });
    expect(xs.notes.join(' ')).toContain('In4.Cu assumed cut out');
  });

  it('embedded microstrip: cover continues to the top surface', () => {
    const xs = ok({ layerId: 'cu5', refAbove: null, refBelow: 'cu6' });
    expect(xs.topology).toBe('embedded-microstrip');
    expect(xs.coverRef).toBe(false);
    expect(xs.baseRef).toBe(true);
    expect(xs.coverOpenMask).toMatchObject({ t: 0.01, er: 3.3 });
    expect(xs.baseOpenMask).toBeNull();
    const total = xs.cover.reduce((a, b) => a + b.t, 0);
    // d4..d0 + cu4..cu0 on the way up
    const expected = 0.14 + 0.2 + 0.14 + 0.2 + 0.12 + 3 * 0.018 + 0.018 + 0.035;
    expect(total).toBeCloseTo(expected, 9);
    expect(xs.notes.join(' ')).toContain('In4.Cu assumed cut out');
  });

  it('no reference', () => {
    const xs = ok({ layerId: 'cu0', refAbove: null, refBelow: null });
    expect(xs.topology).toBe('no-reference');
    expect(xs.baseRef).toBe(false);
    expect(xs.baseOpenMask).toMatchObject({ t: 0.01 });
  });

  it('signal-role reference is allowed with a warning', () => {
    const xs = ok({ layerId: 'cu5', refAbove: 'cu4', refBelow: 'cu7' });
    expect(xs.warnings.join(' ')).toContain('signal');
  });

  it('reference on the wrong side is an error', () => {
    const r = buildCrossSection(exampleStackup(), { layerId: 'cu5', refAbove: null, refBelow: 'cu3' });
    expect(r.ok).toBe(false);
    const r2 = buildCrossSection(exampleStackup(), { layerId: 'cu5', refAbove: 'cu7', refBelow: null });
    expect(r2.ok).toBe(false);
  });

  it('unknown layer or non-copper layer is an error', () => {
    expect(buildCrossSection(exampleStackup(), { layerId: 'nope', refAbove: null, refBelow: null }).ok).toBe(false);
    expect(buildCrossSection(exampleStackup(), { layerId: 'd1', refAbove: null, refBelow: null }).ok).toBe(false);
    expect(buildCrossSection(exampleStackup(), { layerId: 'cu5', refAbove: 'd4', refBelow: null }).ok).toBe(false);
  });

  it('base override on a layer with two prepreg neighbours', () => {
    const s = exampleStackup();
    // make d5 a prepreg so cu5 has prepreg on both sides
    const d5 = s.layers.find((l) => l.id === 'd5')!;
    if (d5.kind === 'dielectric') d5.type = 'prepreg';
    const cu5 = s.layers.find((l) => l.id === 'cu5')!;
    const auto = ok({ layerId: 'cu5', refAbove: 'cu4', refBelow: 'cu6' }, s);
    expect(auto.flipped).toBe(false);
    if (cu5.kind === 'copper') cu5.base = 'above';
    const xs = ok({ layerId: 'cu5', refAbove: 'cu4', refBelow: 'cu6' }, s);
    expect(xs.flipped).toBe(true);
    expect(xs.base[0]).toMatchObject({ t: 0.14, er: 3.93 });
    expect(xs.cover[0]).toMatchObject({ t: 0.2 });
  });

  it('symmetric stripline when both sides match', () => {
    const s = exampleStackup();
    for (const l of s.layers) if (l.kind === 'dielectric' && (l.id === 'd4' || l.id === 'd5')) { l.t = 0.2; l.er = 4; l.type = 'prepreg'; }
    const xs = ok({ layerId: 'cu5', refAbove: 'cu4', refBelow: 'cu6' }, s);
    expect(xs.topology).toBe('stripline-symmetric');
  });
});

describe('flex: coverlay and embedding adhesive', () => {
  const cu = (id: string, t: number, role: 'signal' | 'plane' = 'plane') => ({ kind: 'copper' as const, id, name: id, role, t });
  const di = (id: string, t: number, er: number, o: { type?: 'core' | 'prepreg'; embeds?: boolean } = {}) =>
    ({ kind: 'dielectric' as const, id, material: id, type: o.type ?? 'prepreg', t, er, tand: 0.01, ...(o.embeds ? { embeds: true } : {}) });
  /** PCBWay-like 4L: coverlay PI 12.5 + adh 15 | L1 18 | PI 25 | gum 13 | L2 12 | PI 25 | L3 12 | gum 13 | PI 25 | L4 18 | adh 15 + PI 12.5 */
  const flex = (embeds = true): Stackup => ({
    ...exampleStackup(), maskTop: { t: 0, er: 1, tand: 0 }, maskBottom: { t: 0, er: 1, tand: 0 },
    layers: [
      di('ctf', 0.0125, 3.3, { type: 'core' }), di('cta', 0.015, 3.5, { embeds }),
      cu('L1', 0.018), di('p1', 0.025, 3.3, { type: 'core' }), di('g1', 0.013, 3.5, { embeds }),
      cu('L2', 0.012, 'signal'), di('p2', 0.025, 3.3, { type: 'core' }),
      cu('L3', 0.012), di('g2', 0.013, 3.5, { embeds }), di('p3', 0.025, 3.3, { type: 'core' }),
      cu('L4', 0.018, 'signal'), di('cba', 0.015, 3.5, { embeds }), di('cbf', 0.0125, 3.3, { type: 'core' }),
    ],
  });

  it('outer copper under a coverlay is a covered (embedded) microstrip, base towards the board', () => {
    const xs = ok({ layerId: 'L4', refAbove: 'L3', refBelow: null }, flex());
    expect(xs.outer).toBe(false);
    expect(xs.topology).toBe('embedded-microstrip');
    expect(xs.flipped).toBe(true);
    expect(xs.fill).toEqual({ er: 3.5, tand: 0.01 });
    // adhesive 15 µm embeds 18 µm copper: nothing left over the trace, the film sits on it
    expect(xs.cover.map((c) => c.label)).toEqual(['cbf']);
    expect(xs.warnings.join(' ')).toContain('not thicker than the copper');
    // base: PI 25 then gum 13 (L3 is a plane: the gum keeps its 13 µm)
    expect(xs.base.map((b) => [b.label, b.t])).toEqual([['p3', 0.025], ['g2', 0.013]]);
    expect(xs.notes.join(' ')).toContain('covered (embedded) microstrip');
  });

  it('the gum over an inner signal trace keeps t - T', () => {
    const xs = ok({ layerId: 'L2', refAbove: 'L1', refBelow: 'L3' }, flex());
    expect(xs.base.map((b) => b.label)).toEqual(['p2']);
    expect(xs.cover.map((c) => c.label)).toEqual(['g1', 'p1']);
    expect(xs.cover[0].t).toBeCloseTo(0.001, 12);
    expect(xs.fill?.er).toBe(3.5);
    expect(xs.topology).toBe('stripline-asymmetric');
  });

  it('embeds = t - T is the same cross-section as a finished t - T layer', () => {
    const a = ok({ layerId: 'L2', refAbove: 'L1', refBelow: 'L3' }, flex(true));
    const s = flex(false);
    s.layers = s.layers.map((l) => (l.id === 'g1' && l.kind === 'dielectric' ? { ...l, t: 0.001 } : l));
    const b = ok({ layerId: 'L2', refAbove: 'L1', refBelow: 'L3' }, s);
    const strip = (x: CrossSection) => ({ ...x, base: x.base.map((q) => [+q.t.toFixed(12), q.er]), cover: x.cover.map((q) => [+q.t.toFixed(12), q.er]), notes: [], warnings: [] });
    expect(strip(a)).toEqual(strip(b));
  });

  it('without embeds the nominal thickness is used', () => {
    const xs = ok({ layerId: 'L2', refAbove: 'L1', refBelow: 'L3' }, flex(false));
    expect(xs.cover[0]).toMatchObject({ t: 0.013, er: 3.5 });
  });

  it('a skipped (voided) signal copper keeps the stack height: band plus reduced gum', () => {
    const xs = ok({ layerId: 'L2', refAbove: 'L1', refBelow: null }, flex());
    expect(xs.topology).toBe('embedded-microstrip');
    const below = xs.base.map((b) => b.t).reduce((a, b) => a + b, 0);
    // p2 25 + L3 cut 12 + g2 13 (L3 plane: not reduced) + p3 25 + L4 cut 18 + cba (15 - 18 -> 0) + cbf 12.5
    expect(below).toBeCloseTo(0.025 + 0.012 + 0.013 + 0.025 + 0.018 + 0.0125, 9);
  });

  describe('the trace sinks only into the embedding layer on its cover side', () => {
    const mk = (layers: Stackup['layers']): Stackup => ({ ...exampleStackup(), layers });
    const S = (base?: 'above' | 'below') => ({ ...cu('S', 0.018, 'signal'), ...(base ? { base } : {}) });
    const tOf = (x: CrossSection) => ({ base: x.base.map((b) => [b.label, +b.t.toFixed(9)]), cover: x.cover.map((c) => [c.label, +c.t.toFixed(9)]) });

    it('a microstrip on a 10 µm embedding base keeps the full 10 µm under the trace', () => {
      const xs = ok({ layerId: 'S', refAbove: null, refBelow: 'P' }, mk([S(), di('g', 0.010, 3.5, { embeds: true }), cu('P', 0.018)]));
      expect(xs.topology).toBe('microstrip');
      expect(tOf(xs).base).toEqual([['g', 0.010]]);
      expect(xs.warnings.join(' ')).not.toContain('not thicker');
    });

    it('both neighbours embedding: only the cover-side one loses T, once', () => {
      const L = (base: 'above' | 'below') => mk([cu('A', 0.018), di('ga', 0.030, 3.5, { embeds: true }), S(base),
        di('gb', 0.040, 3.5, { embeds: true }), cu('B', 0.018)]);
      const below = ok({ layerId: 'S', refAbove: 'A', refBelow: 'B' }, L('below'));
      expect(tOf(below)).toEqual({ base: [['gb', 0.040]], cover: [['ga', 0.012]] });
      const above = ok({ layerId: 'S', refAbove: 'A', refBelow: 'B' }, L('above'));
      expect(tOf(above)).toEqual({ base: [['ga', 0.030]], cover: [['gb', 0.022]] });
    });

    it('an embedding base under an inner trace is not reduced', () => {
      const s = mk([cu('A', 0.018), di('c', 0.050, 3.3, { type: 'core' }), S('above'), di('g', 0.025, 3.5, { embeds: true }), cu('B', 0.018)]);
      const xs = ok({ layerId: 'S', refAbove: 'A', refBelow: 'B' }, s);
      expect(tOf(xs)).toEqual({ base: [['c', 0.050]], cover: [['g', 0.007]] });
      const s2 = mk([cu('A', 0.018), di('g', 0.025, 3.5, { embeds: true }), S('above'), di('c', 0.050, 3.3, { type: 'core' }), cu('B', 0.018)]);
      expect(tOf(ok({ layerId: 'S', refAbove: 'A', refBelow: 'B' }, s2))).toEqual({ base: [['g', 0.025]], cover: [['c', 0.050]] });
    });
  });

  describe('an embedding layer that vanishes next to a reference', () => {
    // plane | 10 µm embeds | 18 µm signal | 50 µm core | plane: the core is the base, the adhesive the cover side
    const s = (): Stackup => ({
      ...exampleStackup(),
      layers: [cu('A', 0.018), di('g', 0.010, 3.5, { embeds: true }), cu('S', 0.018, 'signal'), di('c', 0.050, 3.3, { type: 'core' }), cu('B', 0.018)],
    });

    it('is an error in a stripline (the trace touches the plane)', () => {
      const r = buildCrossSection(s(), { layerId: 'S', refAbove: 'A', refBelow: 'B' });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toMatch(/S touches A: g \(10\.0 µm\) is not thicker than the copper it embeds \(18\.0 µm\)/);
    });

    it('is an error with only the cover-side reference', () => {
      const r = buildCrossSection(s(), { layerId: 'S', refAbove: 'A', refBelow: null });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toMatch(/S touches A/);
    });

    it('stays a warning when that side is open', () => {
      const xs = ok({ layerId: 'S', refAbove: null, refBelow: 'B' }, s());
      expect(xs.warnings.join(' ')).toContain('not thicker than the copper');
    });
  });

  it('top copper under a coverlay with a plane below', () => {
    const xs = ok({ layerId: 'L1', refAbove: null, refBelow: 'L2' }, { ...flex(), layers: flex().layers.map((l) => (l.id === 'L2' ? { ...l, role: 'plane' as const } : l)) });
    expect(xs.flipped).toBe(false);
    expect(xs.topology).toBe('embedded-microstrip');
    expect(xs.base.map((b) => [b.label, b.t])).toEqual([['p1', 0.025], ['g1', 0.013]]);
    expect(xs.cover.map((c) => c.label)).toEqual(['ctf']);
  });
});
