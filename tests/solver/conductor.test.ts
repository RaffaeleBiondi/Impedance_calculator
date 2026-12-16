import { describe, expect, it, vi } from 'vitest';

// Count the conductor-loss evaluations, to check that synthesis pays for it once (the final result), not per search point.
// `failCond` makes it throw, to check that a conductor-loss failure never fails the analysis.
let calls = 0;
let failCond = false;
vi.mock('../../src/solver/conductor', async (orig) => {
  const m = await orig<typeof import('../../src/solver/conductor')>();
  return {
    ...m,
    conductorLoss: (...a: Parameters<typeof m.conductorLoss>) => {
      calls++;
      if (failCond) throw new Error('forced conductor-loss failure');
      return m.conductorLoss(...a);
    },
  };
});
import type { CrossSection } from '../../src/model/crossSection';
import { conductorLoss, recede, rdcPerM, recessionDeltaL, RHO_CU, skinDepthM } from '../../src/solver/conductor';
import { analyze, makeBuild, type AnalyzeRequest } from '../../src/solver/engine';
import { richDiff, richSE } from '../../src/solver/line';
import type { LineGeom } from '../../src/solver/problem';
import { findW } from '../../src/solver/synthesis';
import { sel, stack, xsOf } from '../helpers/stackups';

/** Homogeneous stripline, b = 0.4 mm plane to plane, trace T centred (planes cu0 / cu2, trace cu1). */
const stripStack = (T = 0.035) => stack([['cu', 0.035], ['d', (0.4 - T) / 2, 4], ['cu', T, 'signal'], ['d', (0.4 - T) / 2, 4], ['cu', 0.035]]);
const strip = (T = 0.035): CrossSection => xsOf(stripStack(T), sel('cu1', 'cu0', 'cu2'));
const micro = (): CrossSection => xsOf(stack([['cu', 0.035, 'signal'], ['d', 0.1, 4], ['cu', 0.035]]), sel('cu0', null, 'cu1'));
const seLoss = (xs: CrossSection, line: LineGeom, fGHz: number, q = 1) => {
  const b = makeBuild(xs, line);
  return conductorLoss(xs, line, 'se', richSE(b, q, b.order).Z0, fGHz, q, b.order, makeBuild);
};

/**
 * A sidewall from (xBase, 0) to (xTop, T) moved by d along its normal, toward −x (s = 1) or +x (s = −1), and cut by the
 * receded base y = d and top y = T − d: [x at the base, x at the top]. Plain line geometry, independent of recede().
 */
function offsetSide(xBase: number, xTop: number, T: number, d: number, s: 1 | -1): [number, number] {
  const ux = xTop - xBase, uy = T, n = Math.hypot(ux, uy);
  const px = xBase - s * d * uy / n, py = s * d * ux / n; // normal (−uy, ux)/n points to −x
  const x = (y: number): number => px + (y - py) * ux / uy;
  return [x(d), x(T - d)];
}

describe('conductor loss: primitives', () => {
  it('skin depth of copper at 1 GHz is 2.0898 µm', () => {
    expect(Math.abs(skinDepthM(1) * 1e6 - 2.0898)).toBeLessThan(0.001);
    expect(RHO_CU).toBe(1.7241e-8);
  });

  it('DC resistance of 0.1 × 0.035 mm copper is 4.926 Ω/m', () => {
    expect(Math.abs(rdcPerM(0.1, 0.1, 0.035) - 4.926)).toBeLessThan(0.001);
    expect(rdcPerM(0.1, 0.08, 0.035)).toBeCloseTo(RHO_CU / (0.035 * 0.09 * 1e-6), 9); // trapezoid: mean width
  });
});

describe('conductor loss: recede()', () => {
  const d = 0.001;
  it('stripline: trace faces and both planes recede', () => {
    const xs = strip(), r = recede(xs, { W: 0.2 }, d)!;
    expect(r.xs.T).toBeCloseTo(0.035 - 2 * d, 12);
    expect(r.line.W).toBeCloseTo(0.2 - 2 * d, 12);
    // one slab per side: it grows by d at the trace face and d at the plane
    expect(r.xs.base[0].t).toBeCloseTo(xs.base[0].t + 2 * d, 12);
    expect(r.xs.cover[0].t).toBeCloseTo(xs.cover[0].t + 2 * d, 12);
    expect(xs.base[0].t).toBeCloseTo(0.1825, 12); // input untouched
  });

  it('multi-slab sides: the face slab and the plane slab each grow by d', () => {
    const xs = xsOf(stack([['cu', 0.035], ['d', 0.1, 4], ['d', 0.05, 3], ['cu', 0.035, 'signal'], ['d', 0.05, 3], ['d', 0.1, 4], ['cu', 0.035]]), sel('cu1', 'cu0', 'cu2'));
    const r = recede(xs, { W: 0.2 }, d)!;
    expect(r.xs.base.map((s) => s.t)).toEqual(xs.base.map((s, i, a) => s.t + (i === 0 ? d : 0) + (i === a.length - 1 ? d : 0)));
    expect(r.xs.cover.map((s) => s.t)).toEqual(xs.cover.map((s, i, a) => s.t + (i === 0 ? d : 0) + (i === a.length - 1 ? d : 0)));
  });

  it('rectangle: pair inner edges and coplanar GND edges move back (S + 2d, G + 2d), W − 2d', () => {
    const r = recede(strip(), { W: 0.1, S: 0.15, G: 0.2 }, d)!;
    expect(r.line.W).toBeCloseTo(0.1 - 2 * d, 12);
    expect(r.line.S).toBeCloseTo(0.15 + 2 * d, 12);
    expect(r.line.G).toBeCloseTo(0.2 + 2 * d, 12);
    expect(r.line.Wtop).toBeUndefined();
    expect(recede(strip(), { W: 0.1, G: null }, d)!.line.G).toBeNull();
  });

  it('trapezoid: every sidewall (trace, pair inner edge, coplanar GND) moves d along its normal', () => {
    // Independent construction: offset each sidewall line by d along its normal and intersect it with the receded
    // base (y = d) and top (y = T − d); compare with the x positions the problem builder makes of recede()'s output.
    const T = 0.035, W = 0.1, Wtop = 0.07, S = 0.15, G = 0.2, dd = 0.003, ins = (W - Wtop) / 2;
    const r = recede(strip(), { W, Wtop, S, G }, dd)!;
    const xa = S / 2, xb = xa + W, xg = xb + G; // base edges in the half domain; metal on +x of xa and xg, on −x of xb
    const [ia, iaTop] = offsetSide(xa, xa + ins, T, dd, -1);
    const [ob, obTop] = offsetSide(xb, xb - ins, T, dd, 1);
    const [gb, gbTop] = offsetSide(xg, xg + ins, T, dd, -1);
    const L = r.line as { W: number; Wtop: number; S: number; G: number }, ins1 = (L.W - L.Wtop) / 2, T1 = r.xs.T;
    expect(T1).toBeCloseTo(T - 2 * dd, 12);
    expect(L.S / 2).toBeCloseTo(ia, 12);
    expect(L.S / 2 + L.W).toBeCloseTo(ob, 12);
    expect(L.S / 2 + L.W + L.G).toBeCloseTo(gb, 12);
    expect(L.S / 2 + ins1).toBeCloseTo(iaTop, 12); // tops: same slope ins1 / T1 as the original
    expect(L.S / 2 + L.W - ins1).toBeCloseTo(obTop, 12);
    expect(L.S / 2 + L.W + L.G + ins1).toBeCloseTo(gbTop, 12);
    expect(ins1 / T1).toBeCloseTo(ins / T, 12);
  });

  it('bare outer trace: base side recedes, the cover side is air (nothing grows)', () => {
    const xs = micro(), r = recede(xs, { W: 0.2 }, d)!;
    expect(xs.outer).toBe(true);
    expect(r.xs.cover).toEqual([]);
    expect(r.xs.base[0].t).toBeCloseTo(0.1 + 2 * d, 12); // trace base + plane
  });

  it('covered outer copper (coverlay, open cover side): cover[0] grows by d only; open base side has no plane', () => {
    const xs = xsOf(stack([['d', 0.0125, 3.4, 'core'], ['d', 0.015, 3], ['cu', 0.018, 'signal'], ['d', 0.1, 4], ['cu', 0.018]]), sel('cu0', null, 'cu1'));
    expect(xs.outer).toBe(false);
    expect(xs.coverRef).toBe(false);
    const r = recede(xs, { W: 0.2 }, d)!;
    expect(r.xs.cover[0].t).toBeCloseTo(xs.cover[0].t + d, 12);
    expect(r.xs.cover[1].t).toBeCloseTo(xs.cover[1].t, 12);
    const open = xsOf(stack([['cu', 0.035, 'signal'], ['d', 0.2, 4], ['cu', 0.035]]), sel('cu0', null, null));
    expect(recede(open, { W: 0.2, G: 0.1 }, d)!.xs.base.map((s) => s.t)).toEqual(open.base.map((s, i) => s.t + (i === 0 ? d : 0)));
  });

  it('empty slab lists get a recession slab of thickness d', () => {
    const xs: CrossSection = { ...strip(), cover: [], coverRef: false };
    expect(recede(xs, { W: 0.2 }, d)!.xs.cover).toEqual([{ t: d, er: 1, tand: 0, label: 'recession' }]);
  });

  it('null when the trace is not wider or thicker than 2d', () => {
    expect(recede(strip(), { W: 0.002 }, d)).toBeNull();
    expect(recede(strip(0.002), { W: 0.2 }, d)).toBeNull();
    expect(recede(strip(), { W: 0.1, Wtop: 0.0005 }, d)).toBeNull(); // steep wall: the top corner recedes by 2d·(sec − tan θ)
  });
});

describe('conductor loss: Wheeler', () => {
  it('R_ac ∝ √f on a 35 µm stripline (ratio 4 GHz / 1 GHz within 2 ± 0.02)', () => {
    const xs = strip(), line = { W: 0.2 };
    const r1 = seLoss(xs, line, 1), r4 = seLoss(xs, line, 4);
    expect(r1.method).toBe('wheeler');
    expect(Math.abs(r4.racOhmPerM / r1.racOhmPerM - 2)).toBeLessThan(0.02);
    expect(r1.rOhmPerM).toBeCloseTo(Math.hypot(r1.rdcOhmPerM, r1.racOhmPerM), 12);
    expect(r1.lossDbPerM).toBeGreaterThan(0);
  });

  it('method dc when δ ≥ T/2', () => {
    // 5 µm copper: T/2 = 2.5 µm; δ(1 GHz) = 2.09 µm < 2.5, δ(0.5 GHz) = 2.96 µm ≥ 2.5
    const xs = strip(0.005);
    const lo = seLoss(xs, { W: 0.2 }, 0.5), hi = seLoss(xs, { W: 0.2 }, 1);
    expect(lo.method).toBe('dc');
    expect(lo.racOhmPerM).toBeNaN();
    expect(lo.rOhmPerM).toBe(lo.rdcOhmPerM);
    expect(hi.method).toBe('wheeler');
  });

  it('pair: odd mode gives per-trace values (Rdc of one trace, R_ac ≈ the isolated trace\'s when far apart)', () => {
    const xs = strip(), line = { W: 0.15, S: 2 };
    const b = makeBuild(xs, line), d = richDiff(b, 1, b.order);
    const c = conductorLoss(xs, line, 'odd', d.Zodd, 1, 1, b.order, makeBuild);
    const s = seLoss(xs, { W: 0.15 }, 1);
    expect(c.rdcOhmPerM).toBeCloseTo(rdcPerM(0.15, 0.15, 0.035), 12);
    expect(Math.abs(c.racOhmPerM / s.racOhmPerM - 1)).toBeLessThan(0.005);
    expect(c.notes.some((n) => /odd-mode/.test(n))).toBe(true);
  });

  it('the receded geometry is solved on the base grid mapped key to key, and ΔL is mesh-converged at q 1', () => {
    const xs = micro(), line = { W: 0.2 }, d = skinDepthM(10) * 1e3 / 2;
    const b = makeBuild(xs, line);
    const a = recessionDeltaL(xs, line, 'se', d, 1, b.order, makeBuild)!, f = recessionDeltaL(xs, line, 'se', d, 4, b.order, makeBuild)!;
    expect(a.mapped && f.mapped).toBe(true);
    expect(Math.abs(a.dL / f.dL - 1)).toBeLessThan(0.002);
  });
});

describe('conductor loss: trapezoid and grid fallback', () => {
  const C0 = 299792458;
  // Air-only lines: L = Z0 / c (εeff = 1), so ΔL of a hand-built receded geometry comes straight from two Z0 solves.
  const mic = (t: number, H: number): CrossSection => xsOf(stack([['cu', t, 'signal'], ['d', H, 1], ['cu', 0.035]]), sel('cu0', null, 'cu1'));
  const str = (t: number, h: number): CrossSection => xsOf(stack([['cu', 0.035], ['d', h, 1], ['cu', t, 'signal'], ['d', h, 1], ['cu', 0.035]]), sel('cu1', 'cu0', 'cu2'));
  const Lse = (xs: CrossSection, line: LineGeom): number => { const b = makeBuild(xs, line); return richSE(b, 2, b.order).Z0 / C0; };
  const Lodd = (xs: CrossSection, line: LineGeom): number => { const b = makeBuild(xs, line); return richDiff(b, 2, b.order).Zodd / C0; };
  const T = 0.035, W = 0.1, d = 0.003;

  it('microstrip trapezoid (tan θ 0.35): ΔL matches an independent normal recession within 0.5 %; the 2d shrink is > 5 % off', () => {
    const Wtop = W - 0.7 * T, x0 = mic(T, 0.1), x1 = mic(T - 2 * d, 0.1 + 2 * d);
    const [wb, wt] = offsetSide(W / 2, Wtop / 2, T, d, 1);
    const L0 = Lse(x0, { W, Wtop });
    const hand = Lse(x1, { W: 2 * wb, Wtop: 2 * wt }) - L0;
    const naive = Lse(x1, { W: W - 2 * d, Wtop: Wtop - 2 * d }) - L0;
    const b = makeBuild(x0, { W, Wtop });
    const r = recessionDeltaL(x0, { W, Wtop }, 'se', d, 2, b.order, makeBuild)!;
    expect(r.mapped).toBe(true);
    expect(Math.abs(r.dL / hand - 1)).toBeLessThan(0.005);
    expect(naive / hand - 1).toBeLessThan(-0.05);
  });

  it('stripline pair with coplanar GND, trapezoid (tan θ 0.5): odd-mode ΔL matches an independent normal recession within 0.5 %', () => {
    const Wtop = W - 1.0 * T, S = 0.1, G = 0.08, h = 0.1, ins = (W - Wtop) / 2, tn = ins / T;
    const xa = S / 2, xb = xa + W, xg = xb + G;
    const [ia] = offsetSide(xa, xa + ins, T, d, -1), [ob, obTop] = offsetSide(xb, xb - ins, T, d, 1), [gb] = offsetSide(xg, xg + ins, T, d, -1);
    const hand = Lodd(str(T - 2 * d, h + 2 * d), { W: ob - ia, Wtop: obTop - (ia + tn * (T - 2 * d)), S: 2 * ia, G: gb - ob })
      - Lodd(str(T, h), { W, Wtop, S, G });
    const x0 = str(T, h), b = makeBuild(x0, { W, Wtop, S, G });
    const r = recessionDeltaL(x0, { W, Wtop, S, G }, 'odd', d, 2, b.order, makeBuild)!;
    expect(r.mapped).toBe(true);
    expect(Math.abs(r.dL / hand - 1)).toBeLessThan(0.005);
  });

  it('a receded geometry that cannot use the mapped grid says so in the notes', () => {
    // Empty cover list: recede() adds a 'recession' slab, i.e. a new key line, so the key lists differ.
    const xs: CrossSection = { ...strip(), cover: [], coverRef: false, topology: 'embedded-microstrip' };
    const b = makeBuild(xs, { W: 0.2 });
    expect(recessionDeltaL(xs, { W: 0.2 }, 'se', 0.001, 1, b.order, makeBuild)!.mapped).toBe(false);
    const fall = seLoss(xs, { W: 0.2 }, 1), ok = seLoss(strip(), { W: 0.2 }, 1);
    expect(fall.method).toBe('wheeler');
    expect(fall.notes.some((n) => /meshed afresh/.test(n))).toBe(true);
    expect(ok.notes.some((n) => /meshed afresh/.test(n))).toBe(false);
  });
});

describe('conductor loss: engine and synthesis', () => {
  const req = (o: Partial<AnalyzeRequest> = {}): AnalyzeRequest =>
    ({ stackup: stripStack(), sel: sel('cu1', 'cu0', 'cu2'), line: { type: 'se', W: 0.2, etch: false }, q: 1, freqGHz: 1, ...o });

  it('cond only when requested and f > 0; lossDbPerM stays the dielectric loss', () => {
    const off = analyze(req()), on = analyze(req({ conductor: true }));
    if (!off.ok || !on.ok || off.kind !== 'se' || on.kind !== 'se') throw new Error('analyze failed');
    expect('cond' in off).toBe(false);
    expect(on.cond?.method).toBe('wheeler');
    expect(on.lossDbPerM).toBe(off.lossDbPerM);
    expect(on.r.Z0).toBe(off.r.Z0);
    const f0 = analyze(req({ conductor: true, freqGHz: 0 })), fu = analyze(req({ conductor: true, freqGHz: undefined }));
    expect(f0.ok && !('cond' in f0)).toBe(true);
    expect(fu.ok && !('cond' in fu)).toBe(true);
  });

  it('a conductor-loss failure omits cond and leaves the analysis unchanged', () => {
    const off = analyze(req());
    failCond = true;
    try {
      const on = analyze(req({ conductor: true }));
      if (!off.ok || !on.ok || off.kind !== 'se' || on.kind !== 'se') throw new Error('analyze failed');
      expect('cond' in on).toBe(false);
      expect(on.r.Z0).toBe(off.r.Z0);
      expect(on.lossDbPerM).toBe(off.lossDbPerM);
    } finally {
      failCond = false;
    }
  });

  it('pair: cond in the odd mode, per trace (α = R / 2·Zodd)', () => {
    const r = analyze(req({ conductor: true, line: { type: 'diff', W: 0.15, S: 0.2, etch: false } }));
    if (!r.ok || r.kind !== 'diff' || !r.cond) throw new Error('no cond');
    expect(r.cond.lossDbPerM).toBeCloseTo(8.685889638 * r.cond.rOhmPerM / (2 * r.r.Zodd), 9);
    expect(r.cond.rdcOhmPerM).toBeCloseTo(rdcPerM(0.15, 0.15, 0.035), 12);
  });

  it('synthesis: same W with the flag on; conductor loss computed once, on the final result', () => {
    calls = 0;
    const off = findW(req(), 50);
    expect(calls).toBe(0);
    const on = findW(req({ conductor: true }), 50);
    if (!off.ok || !on.ok) throw new Error('synthesis failed');
    expect(calls).toBe(1);
    expect(on.W).toBe(off.W);
    expect(on.z).toBe(off.z);
    expect(on.result.ok && on.result.cond?.method).toBe('wheeler');
  });
});
