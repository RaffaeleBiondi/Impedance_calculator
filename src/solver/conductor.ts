import type { CrossSection, Slab } from '../model/crossSection';
import { makeGrid } from './grid';
import { solveCap } from './fv';
import type { LineGeom } from './problem';
import type { BuildFn, Mode } from './types';

/** Annealed copper, IACS 100 % at 20 °C: 1/58 Ω·mm²/m. */
export const RHO_CU = 1.7241e-8; // Ω·m
const MU0 = 1.25663706212e-6; // H/m
const C0 = 299792458; // m/s
const EPS0 = 8.8541878128e-12; // F/m
export const NP_DB = 8.685889638; // dB per neper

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

export function skinDepthM(fGHz: number, rho = RHO_CU): number {
  return Math.sqrt(rho / (Math.PI * fGHz * 1e9 * MU0));
}

/** DC resistance per metre of a trace of base width W, top width Wtop and thickness T (mm). */
export function rdcPerM(W: number, Wtop: number, T: number, rho = RHO_CU): number {
  return rho / (T * (W + Wtop) / 2 * 1e-6);
}

const grow = (a: Slab[], k: number, d: number): Slab[] => {
  if (a.length === 0) return [{ t: d, er: 1, tand: 0, label: 'recession' }];
  return a.map((s, i) => (i === k ? { ...s, t: s.t + d } : s));
};

/**
 * Wheeler's incremental-inductance geometry: every metal wall receded by d (mm) into its conductor.
 * The trace loses d on each face (W, W_top and T shrink by 2d; base and top faces move away from their
 * neighbours), coplanar GND edges and the pair's inner edges move back by d (G and S grow by 2d), and each
 * reference plane moves away by d (the slab next to it grows). Only the air capacitance of this geometry is used,
 * so the permittivities are irrelevant.
 */
export function recede(xs: CrossSection, line: LineGeom, d: number): { xs: CrossSection; line: LineGeom } | null {
  const T = xs.T - 2 * d, W = line.W - 2 * d;
  const Wtop = line.Wtop != null ? line.Wtop - 2 * d : undefined;
  if (!(T > 0) || !(W > 0) || (Wtop !== undefined && !(Wtop > 0))) return null;
  let base = grow(xs.base, 0, d); // trace base recedes
  if (xs.baseRef) base = grow(base, base.length - 1, d); // base plane recedes
  let cover = xs.cover;
  if (!xs.outer) {
    cover = grow(cover, 0, d); // trace top recedes
    if (xs.coverRef) cover = grow(cover, cover.length - 1, d);
  }
  return {
    xs: { ...xs, T, base, cover },
    line: {
      ...line, W, Wtop,
      S: line.S != null ? line.S + 2 * d : line.S,
      G: line.G != null && line.G > 0 ? line.G + 2 * d : line.G,
    },
  };
}

/** Air capacitance of the full line (SE) or of one trace (odd mode), F/m, Richardson-extrapolated from q and 2q. */
function airCap(build: BuildFn, mode: Mode, q: number, order: number): number {
  const k = mode === 'se' ? 2 : 1;
  const at = (qq: number): number => {
    const p = build(mode, qq);
    return k * solveCap(p, makeGrid(p), false).c * EPS0;
  };
  const a = at(q), b = at(2 * q);
  return b + (b - a) / (Math.pow(2, order) - 1);
}

/**
 * Conductor loss of a line: DC resistance of the trace and skin-effect resistance from Wheeler's incremental
 * inductance rule, R = ω·ΔL with ΔL the change of the external inductance L = 1/(c²·C_air) when every metal wall
 * recedes by δ/2. Smooth copper (no roughness), uniform resistivity, return planes included in the skin-effect
 * term only. A pair is solved in the odd mode (the differential loss).
 */
export function conductorLoss(
  xs: CrossSection, line: LineGeom, mode: 'se' | 'odd', z: number, fGHz: number, q: number, order: number,
  makeBuild: (xs: CrossSection, line: LineGeom) => BuildFn,
): ConductorLoss {
  const notes: string[] = ['Smooth copper (no surface roughness), resistivity 1.724e-8 Ω·m (annealed copper at 20 °C).'];
  const delta = skinDepthM(fGHz);
  const dmm = (delta * 1e3) / 2; // recession δ/2 in mm
  const Wtop = line.Wtop ?? line.W;
  const rdc = rdcPerM(line.W, Wtop, xs.T);
  const rec = delta * 1e3 < xs.T / 2 ? recede(xs, line, dmm) : null;
  let rac = NaN, r = rdc, method: ConductorLoss['method'] = 'dc';
  if (rec) {
    const ca0 = airCap(makeBuild(xs, line), mode, q, order);
    const ca1 = airCap(makeBuild(rec.xs, rec.line), mode, q, order);
    const dL = 1 / (C0 * C0 * ca1) - 1 / (C0 * C0 * ca0);
    rac = 2 * Math.PI * fGHz * 1e9 * dL;
    r = Math.sqrt(rdc * rdc + rac * rac);
    method = 'wheeler';
    notes.push('Skin effect from Wheeler\'s incremental inductance (walls receded by δ/2); R = √(Rdc² + Rac²).');
  } else {
    notes.push(`Skin depth ${(delta * 1e6).toFixed(2)} µm is not below T/2: DC resistance of the trace only.`);
  }
  if (mode === 'odd') notes.push('Pair: odd-mode (differential) loss; resistances per trace.');
  return { rdcOhmPerM: rdc, racOhmPerM: rac, rOhmPerM: r, lossDbPerM: NP_DB * r / (2 * z), skinUm: delta * 1e6, method, notes };
}
