import type { CrossSection, Slab } from '../model/crossSection';
import { makeGrid, uniqSorted } from './grid';
import { solveCap } from './fv';
import type { LineGeom } from './problem';
import type { BuildFn, Grid, Mode, Problem } from './types';

/** Annealed copper, IACS 100 % at 20 °C: 1/58 Ω·mm²/m. */
export const RHO_CU = 1.7241e-8; // Ω·m
const MU0 = 1.25663706212e-6; // H/m
const C0 = 299792458; // m/s
const EPS0 = 8.8541878128e-12; // F/m
export const NP_DB = 8.685889638; // dB per neper (20 / ln 10)

export interface ConductorLoss {
  /** DC resistance of one trace (per trace of a pair), Ω/m. Return planes are not included. */
  rdcOhmPerM: number;
  /** Skin-effect resistance of the line (trace + return; per trace in odd mode), Ω/m. NaN when the skin depth is too large. */
  racOhmPerM: number;
  /** Resistance used for the loss: √(Rdc² + Rac²), or Rdc when the skin depth is ≥ T/2. Ω/m. */
  rOhmPerM: number;
  /** Conductor attenuation R / (2·Z), dB/m (odd mode for a pair, which is the differential loss). */
  lossDbPerM: number;
  skinUm: number;
  /** 'wheeler': skin effect from the incremental inductance; 'dc': skin depth ≥ T/2, DC resistance only. */
  method: 'wheeler' | 'dc';
  notes: string[];
}

/** Skin depth δ = √(ρ / (π f μ0)), m. */
export function skinDepthM(fGHz: number, rho = RHO_CU): number {
  return Math.sqrt(rho / (Math.PI * fGHz * 1e9 * MU0));
}

/** DC resistance per metre of a trace of base width W, top width Wtop and thickness T (mm). */
export function rdcPerM(W: number, Wtop: number, T: number, rho = RHO_CU): number {
  return rho / (T * (W + Wtop) / 2 * 1e-6);
}

/** Grow slab k by d; an empty list (trace face directly on nothing) gets a slab of thickness d. */
const grow = (a: Slab[], k: number, d: number): Slab[] => {
  if (a.length === 0) return [{ t: d, er: 1, tand: 0, label: 'recession' }];
  return a.map((s, i) => (i === k ? { ...s, t: s.t + d } : s));
};

/**
 * Wheeler's incremental-inductance geometry: every metal wall receded by d (mm) into its conductor, along its normal.
 * Base and top faces move away from their neighbours by d (T shrinks by 2d), each reference plane moves away by d
 * (the slab next to it grows), a bare outer trace has air above it (only its top face moves), and open sides (no
 * plane) have no metal to recede. Coplanar GND copper shares the trace layer, so its faces recede with T.
 *
 * Sidewalls: with tn = (W − W_top)/(2T) the tangent of the sidewall angle from vertical (0 for a rectangle) and
 * sec = √(1 + tn²), a sidewall moved by d along its normal shifts by d·sec horizontally at every height, and the
 * new base and top sit d inside the old ones, where the slanted wall is d·tn further in or out. So
 * W' = W − 2d·(sec + tn), W_top' = W_top − 2d·(sec − tn), and the gaps measured at the base, the pair's S and the
 * coplanar G (whose GND sidewall carries the same slope), grow by 2d·(sec + tn). The receded trapezoid keeps the
 * same tn. A rectangle gets W − 2d, S + 2d, G + 2d. (Shrinking W and W_top by 2d alone would be wrong to first
 * order in tn: about −7 % on ΔL at tn 0.35 and −11 % at tn 0.5 on a 35 µm, W 0.1 microstrip.)
 *
 * Only the air capacitance of this geometry is used, so permittivities are irrelevant.
 * Returns null when the receded trace has no width or thickness left.
 */
export function recede(xs: CrossSection, line: LineGeom, d: number): { xs: CrossSection; line: LineGeom } | null {
  const tn = line.Wtop != null && xs.T > 0 ? (line.W - line.Wtop) / (2 * xs.T) : 0;
  const sec = Math.sqrt(1 + tn * tn);
  const T = xs.T - 2 * d, W = line.W - 2 * d * (sec + tn);
  const Wtop = line.Wtop != null ? line.Wtop - 2 * d * (sec - tn) : undefined;
  if (!(T > 0) || !(W > 0) || (Wtop !== undefined && !(Wtop > 0))) return null;
  const gap = 2 * d * (sec + tn); // growth of a gap measured at the base (S, G)
  let base = grow(xs.base, 0, d); // trace base recedes
  if (xs.baseRef) base = grow(base, base.length - 1, d); // base plane recedes
  let cover = xs.cover;
  if (!xs.outer) {
    cover = grow(cover, 0, d); // trace top recedes
    if (xs.coverRef) cover = grow(cover, cover.length - 1, d); // cover plane recedes
  }
  return {
    xs: { ...xs, T, base, cover },
    line: {
      ...line, W, Wtop,
      S: line.S != null ? line.S + gap : line.S,
      G: line.G != null && line.G > 0 ? line.G + gap : line.G,
    },
  };
}

/** Map the nodes of one axis key by key (piecewise linear between corresponding keys); null if the keys differ in count or the result is not increasing. */
function mapAxis(nodes: Float64Array, k0: number[], k1: number[]): Float64Array | null {
  if (k0.length !== k1.length || k0.length < 2) return null;
  const out = new Float64Array(nodes.length);
  let k = 0;
  for (let i = 0; i < nodes.length; i++) {
    const x = nodes[i];
    while (k < k0.length - 2 && x >= k0[k + 1] - 1e-12) k++;
    out[i] = Math.abs(x - k0[k + 1]) <= 1e-12 ? k1[k + 1] : Math.abs(x - k0[k]) <= 1e-12 ? k1[k] : k1[k] + (x - k0[k]) * (k1[k + 1] - k1[k]) / (k0[k + 1] - k0[k]);
    if (i > 0 && !(out[i] > out[i - 1])) return null;
  }
  return out;
}

/**
 * Grid for the receded problem p1: the base problem's grid g0 deformed key to key, so both solves share the node
 * count and topology and the discretisation error cancels in the difference (a freshly graded grid jumps by whole
 * cells as hmin, D and the keys move, which made rich(1,2) of ΔL 2–5 % off on microstrip at 10–40 GHz).
 * Null (use a fresh grid) when the key lists do not correspond.
 */
function mappedGrid(p0: Problem, g0: Grid, p1: Problem): Grid | null {
  const xs = mapAxis(g0.xs, uniqSorted([0, p0.xmax, ...p0.keysX]), uniqSorted([0, p1.xmax, ...p1.keysX]));
  const ys = mapAxis(g0.ys, uniqSorted([0, p0.ymax, ...p0.keysY]), uniqSorted([0, p1.ymax, ...p1.keysY]));
  return xs && ys ? { xs, ys } : null;
}

/**
 * Change of the external inductance when every metal wall recedes by d (mm): ΔL = 1/(c²·C_air') − 1/(c²·C_air),
 * H/m, for the full line (SE) or one trace (odd mode). The air capacitances are Richardson-extrapolated from meshes
 * q and 2q; the receded geometry is solved on the base grid mapped key to key. Null when the geometry cannot recede.
 */
export function recessionDeltaL(
  xs: CrossSection, line: LineGeom, mode: Mode, d: number, q: number, order: number,
  makeBuild: (xs: CrossSection, line: LineGeom) => BuildFn,
): { dL: number; L: number; mapped: boolean } | null {
  const rec = recede(xs, line, d);
  if (!rec) return null;
  const b0 = makeBuild(xs, line), b1 = makeBuild(rec.xs, rec.line);
  const k = mode === 'se' ? 2 : 1; // half domain holds half the SE trace, or one full trace of the pair
  let mapped = true;
  const at = (qq: number): [number, number] => {
    const p0 = b0(mode, qq), g0 = makeGrid(p0), p1 = b1(mode, qq);
    let g1 = mappedGrid(p0, g0, p1);
    if (!g1) { mapped = false; g1 = makeGrid(p1); }
    return [k * solveCap(p0, g0, false).c * EPS0, k * solveCap(p1, g1, false).c * EPS0];
  };
  q = q || 1;
  const a = at(q), b = at(2 * q), f = 1 / (Math.pow(2, order) - 1);
  const c0 = b[0] + (b[0] - a[0]) * f, c1 = b[1] + (b[1] - a[1]) * f;
  const L0 = 1 / (C0 * C0 * c0);
  return { dL: 1 / (C0 * C0 * c1) - L0, L: L0, mapped };
}

/**
 * Conductor loss of a line: DC resistance of the trace and skin-effect resistance from Wheeler's incremental
 * inductance rule, R = ω·ΔL with ΔL the change of the external inductance L = 1/(c²·C_air) when every metal wall
 * recedes by δ/2. Smooth copper (no roughness), uniform resistivity, return planes included in the skin-effect
 * term only. A pair is solved in the odd mode (the differential loss), per trace. Throws when the skin-effect
 * computation gives a non-finite or non-positive ΔL.
 */
export function conductorLoss(
  xs: CrossSection, line: LineGeom, mode: 'se' | 'odd', z: number, fGHz: number, q: number, order: number,
  makeBuild: (xs: CrossSection, line: LineGeom) => BuildFn,
): ConductorLoss {
  const notes: string[] = ['Smooth copper (no surface roughness), resistivity 1.7241e-8 Ω·m (annealed copper at 20 °C).'];
  const delta = skinDepthM(fGHz);
  const dmm = (delta * 1e3) / 2; // recession δ/2 in mm
  const Wtop = line.Wtop ?? line.W;
  const rdc = rdcPerM(line.W, Wtop, xs.T);
  const thick = delta * 1e3 < xs.T / 2;
  const rec = thick ? recessionDeltaL(xs, line, mode, dmm, q, order, makeBuild) : null;
  let rac = NaN, r = rdc, method: ConductorLoss['method'] = 'dc';
  if (rec) {
    if (!(Number.isFinite(rec.dL) && rec.dL > 0)) throw new Error(`Conductor loss: non-physical ΔL ${rec.dL}`);
    rac = 2 * Math.PI * fGHz * 1e9 * rec.dL;
    r = Math.sqrt(rdc * rdc + rac * rac);
    method = 'wheeler';
    notes.push('Skin effect from Wheeler\'s incremental inductance (every metal wall receded by δ/2); R = √(Rdc² + Rac²).');
    if (!rec.mapped) {
      notes.push('The receded geometry could not be solved on the base grid mapped key to key (its key lines differ), so it was '
        + 'meshed afresh: the skin-effect term then carries extra mesh noise (up to a few % at the normal mesh). Use the fine mesh.');
    }
  } else if (thick) {
    notes.push(`Trace not wider than the skin depth ${(delta * 1e6).toFixed(2)} µm: DC resistance of the trace only.`);
  } else {
    notes.push(`Skin depth ${(delta * 1e6).toFixed(2)} µm is not below T/2: DC resistance of the trace only.`);
  }
  if (mode === 'odd') notes.push('Pair: odd-mode (differential) loss; resistances per trace.');
  const lossDbPerM = NP_DB * r / (2 * z);
  if (!Number.isFinite(lossDbPerM)) throw new Error('Conductor loss: non-finite result');
  return { rdcOhmPerM: rdc, racOhmPerM: rac, rOhmPerM: r, lossDbPerM, skinUm: delta * 1e6, method, notes };
}
