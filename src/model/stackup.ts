export type Role = 'signal' | 'plane' | 'mixed';
export interface EtchRule { by: 'fraction' | 'factor'; value: number }
export interface CopperLayer {
  kind: 'copper'; id: string; name: string; role: Role; t: number;
  base?: 'auto' | 'above' | 'below';
  etchOverride?: EtchRule;
}
export interface DielectricLayer {
  kind: 'dielectric'; id: string; material: string; type: 'core' | 'prepreg';
  t: number; er: number; tand: number; materialId?: string;
  /**
   * Flex adhesive / bonding sheet / pure gum: `t` is the nominal (unpressed) thickness and the layer flows
   * into the gaps of the neighbouring signal copper. Over a trace the layer is `t` minus the thickness of each
   * adjacent signal copper, clamped at 0. The trace itself counts only for the layer on its cover side (it is
   * etched on its base and sinks into the other side), once. Plane and mixed copper is treated as solid and
   * does not sink into it. Default false: `t` is the finished distance (rigid prepreg).
   */
  embeds?: boolean;
}
export interface Mask { t: number; er: number; tand: number }
export interface Stackup {
  schema: 'lordoftheohms/stackup@1';
  name: string;
  layers: (CopperLayer | DielectricLayer)[];
  maskTop: Mask; maskBottom: Mask;
  etch: { mode: 'rect' | 'trap'; rule: EtchRule };
}

export interface StackupIssue { level: 'error' | 'warning'; msg: string; layerId?: string }

export function coppers(s: Stackup): CopperLayer[] {
  return s.layers.filter((l): l is CopperLayer => l.kind === 'copper');
}

export function validateStackup(s: Stackup): StackupIssue[] {
  const out: StackupIssue[] = [];
  const err = (msg: string, layerId?: string) => out.push({ level: 'error', msg, layerId });
  const L = s.layers;
  if (L.length === 0) { err('Stackup has no layers'); return out; }
  // Dielectric layers outside the outer copper are allowed: flex coverlay (PI or PET film plus its adhesive).
  const ids = new Set<string>();
  for (let i = 0; i < L.length; i++) {
    const l = L[i];
    if (ids.has(l.id)) err(`Duplicate layer id "${l.id}"`, l.id);
    ids.add(l.id);
    if (i > 0 && l.kind === 'copper' && L[i - 1].kind === 'copper') {
      err('Two copper layers with no dielectric between them', l.id);
    }
    if (l.kind === 'copper') {
      if (!Number.isFinite(l.t) || l.t <= 0) err('Copper thickness must be a finite number > 0', l.id);
    } else {
      if (!Number.isFinite(l.t) || l.t <= 0) err('Dielectric thickness must be a finite number > 0', l.id);
      if (!Number.isFinite(l.er) || l.er < 1) err('Dielectric er must be a finite number >= 1', l.id);
      if (!Number.isFinite(l.tand) || l.tand < 0) err('Dielectric tand must be a finite number >= 0', l.id);
      if (l.embeds !== undefined && typeof l.embeds !== 'boolean') err('Dielectric "embeds" must be true or false', l.id);
    }
  }
  if (coppers(s).length < 2) err('At least two copper layers are required');
  for (const [nm, m] of [['top', s.maskTop], ['bottom', s.maskBottom]] as const) {
    if (!Number.isFinite(m.t) || m.t < 0) err(`Solder mask (${nm}) thickness must be a finite number >= 0`);
    else if (m.t > 0) {
      if (!Number.isFinite(m.er) || m.er < 1) err(`Solder mask (${nm}) er must be a finite number >= 1`);
      if (!Number.isFinite(m.tand) || m.tand < 0) err(`Solder mask (${nm}) tand must be a finite number >= 0`);
    }
  }
  if (!Number.isFinite(s.etch.rule.value) || s.etch.rule.value <= 0) err('Etch rule value must be a finite number > 0');
  return out;
}

const isRef = (l: CopperLayer | DielectricLayer) =>
  l.kind === 'copper' && (l.role === 'plane' || l.role === 'mixed');

export function defaultRefs(s: Stackup, layerId: string): { above: string | null; below: string | null } {
  const i = s.layers.findIndex((l) => l.id === layerId);
  if (i < 0) return { above: null, below: null };
  let above: string | null = null;
  let below: string | null = null;
  for (let j = i - 1; j >= 0; j--) if (isRef(s.layers[j])) { above = s.layers[j].id; break; }
  for (let j = i + 1; j < s.layers.length; j++) if (isRef(s.layers[j])) { below = s.layers[j].id; break; }
  return { above, below };
}

/** mm reduction W - W_top for the layer, using its own T. */
export function etchReduction(s: Stackup, layerId: string): number {
  const l = s.layers.find((x) => x.id === layerId);
  if (!l || l.kind !== 'copper') throw new Error(`Not a copper layer: ${layerId}`);
  const rule = l.etchOverride ?? s.etch.rule;
  return rule.by === 'fraction' ? rule.value * l.t : (2 * l.t) / rule.value;
}

/** Index of the first and last copper layer (-1 when there is none). */
export function copperSpan(s: Stackup): { first: number; last: number } {
  let first = -1, last = -1;
  s.layers.forEach((l, i) => { if (l.kind === 'copper') { if (first < 0) first = i; last = i; } });
  return { first, last };
}

/** Dielectric layers above the first copper (top coverlay) and below the last copper (bottom coverlay). */
export function coverlays(s: Stackup): { top: DielectricLayer[]; bottom: DielectricLayer[] } {
  const { first, last } = copperSpan(s);
  const d = (l: CopperLayer | DielectricLayer): l is DielectricLayer => l.kind === 'dielectric';
  if (first < 0) return { top: [], bottom: [] };
  return { top: s.layers.slice(0, first).filter(d), bottom: s.layers.slice(last + 1).filter(d) };
}
