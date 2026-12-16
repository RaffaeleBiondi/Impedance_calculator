import { useId, useMemo } from 'react';
import type { CrossSection } from '../model/crossSection';
import type { LineGeom } from '../solver/problem';
import type { Unit } from '../model/units';
import type { Stackup } from '../model/stackup';
import { useThemeVersion } from './theme';
import { topologyLabel } from './topology';
import { erText, lenText, unitSuffix } from './lenText';
import { useWidth } from './useWidth';

/** One horizontal band of the schematic cross-section, top to bottom in stackup order. */
export type Row =
  | { kind: 'plane'; name: string }
  | { kind: 'air'; open: boolean } // open: an inner/base side with no reference
  | { kind: 'mask'; t: number; er: number } // flat mask on an open board surface
  | { kind: 'slab'; label: string; t: number; er: number; cut: boolean; flex?: FlexRole }
  | { kind: 'trace'; T: number }
  | { kind: 'more'; n: number; t: number }; // several slabs of an open side, summarised

/** Coverlay film (outside the outermost copper) or copper-embedding adhesive. */
export type FlexRole = 'film' | 'glue';

export interface RefNames { above: string | null; below: string | null }

/** Bands of the cross-section in physical (stackup) order, top first. */
export function stackRows(xs: CrossSection, names: RefNames, roles?: SlabRoles): Row[] {
  const baseName = xs.flipped ? names.above : names.below;
  const coverName = xs.flipped ? names.below : names.above;
  const slab = (s: CrossSection['base'][number], flex?: FlexRole | null): Row =>
    ({ kind: 'slab', label: s.label, t: s.t, er: s.er, cut: /\(cut out\)$/.test(s.label), ...(flex ? { flex } : {}) });
  const up: Row[] = []; // away from the base
  if (xs.baseRef) up.push({ kind: 'plane', name: baseName ?? 'plane' });
  else {
    up.push({ kind: 'air', open: true });
    if (xs.baseOpenMask) up.push({ kind: 'mask', t: xs.baseOpenMask.t, er: xs.baseOpenMask.er });
  }
  for (let k = xs.base.length - 1; k >= 0; k--) up.push(slab(xs.base[k], roles?.base[k]));
  up.push({ kind: 'trace', T: xs.T });
  if (xs.outer) up.push({ kind: 'air', open: false });
  else {
    xs.cover.forEach((c, k) => up.push(slab(c, roles?.cover[k])));
    if (xs.coverRef) up.push({ kind: 'plane', name: coverName ?? 'plane' });
    else {
      if (xs.coverOpenMask) up.push({ kind: 'mask', t: xs.coverOpenMask.t, er: xs.coverOpenMask.er });
      up.push({ kind: 'air', open: true });
    }
  }
  // Base below (not flipped): "away from the base" is up, so reverse for top-down order.
  return xs.flipped ? up : up.reverse();
}

/**
 * On an open side (no reference, slabs running to the board surface) keep the `keep` slabs nearest the trace and
 * summarise the rest as one 'more' band. Referenced sides are left as they are.
 */
export function compactRows(rows: Row[], keep = 2): Row[] {
  const ti = rows.findIndex((r) => r.kind === 'trace');
  if (ti < 0) return rows;
  const side = (nearFirst: Row[]): Row[] => {
    const last = nearFirst[nearFirst.length - 1];
    if (!last || last.kind !== 'air' || !last.open) return nearFirst;
    const slabs = nearFirst.filter((r): r is Extract<Row, { kind: 'slab' }> => r.kind === 'slab');
    if (slabs.length <= keep + 1) return nearFirst;
    const rest = slabs.slice(keep);
    const more: Row = { kind: 'more', n: rest.length, t: rest.reduce((a, r) => a + r.t, 0) };
    return [...slabs.slice(0, keep), more, ...nearFirst.filter((r) => r.kind !== 'slab')];
  };
  const above = side(rows.slice(0, ti).reverse()).reverse();
  const below = side(rows.slice(ti + 1));
  return [...above, rows[ti], ...below];
}

/** One-line description of the bands, top to bottom (open sides summarised unless compact is false). */
export function geometryLine(xs: CrossSection, names: RefNames, unit: Unit, compact = true): string {
  const rows = stackRows(xs, names);
  return (compact ? compactRows(rows) : rows).map((r) => {
    switch (r.kind) {
      case 'plane': return r.name;
      case 'air': return r.open ? 'open' : 'air';
      case 'mask': return `mask ${lenText(r.t, unit)} εr ${erText(r.er)}`;
      case 'slab': return `${r.label} ${lenText(r.t, unit)} εr ${erText(r.er)}`;
      case 'more': return `… ${r.n} layers to surface (${lenText(r.t, unit)})`;
      case 'trace': {
        const m = xs.outer && xs.coverMask ? ` + mask ${lenText(xs.coverMask.t, unit)} εr ${erText(xs.coverMask.er)}` : '';
        return `T ${lenText(r.T, unit)}${m}`;
      }
    }
  }).join(' | ');
}

/** Default drawing width (viewBox units = CSS px once measured); the drawing follows its container width. */
const VW0 = 640;
const LX = 8;

function rowHeight(r: Row): number {
  switch (r.kind) {
    case 'plane': return 18;
    case 'air': return r.open ? 30 : 38;
    case 'mask': return 16;
    case 'trace': return 24;
    case 'more': return 26;
    case 'slab': return Math.min(60, Math.max(40, r.t * 160));
  }
}

const S = (v: string) => ({ fill: `var(${v})` });

/** Flex material roles, taken from the stackup: coverlay film (outside the outer copper) and adhesives that embed copper. */
export interface FlexInfo { film: Set<string>; glue: Set<string>; fill: { kind: FlexRole; name: string } | null }

export function flexInfo(s: Stackup, layerId: string, flipped: boolean): FlexInfo {
  const L = s.layers;
  const role = (i: number) => flexRole(L, i);
  const film = new Set<string>(), glue = new Set<string>();
  L.forEach((l, i) => {
    const r = role(i);
    if (r === 'glue') glue.add((l as { material: string }).material);
    else if (r === 'film') film.add((l as { material: string }).material);
  });
  // The dielectric that fills the trace row is the cover-side neighbour (above when the base is below).
  const i = L.findIndex((l) => l.id === layerId);
  const j = i >= 0 ? (flipped ? i + 1 : i - 1) : -1;
  const n = j >= 0 ? L[j] : undefined;
  const r = j >= 0 ? role(j) : null;
  const fill = n && n.kind === 'dielectric' && r ? { kind: r, name: n.material } : null;
  return { film, glue, fill };
}

/** Role of layer i by position and flag (not by material name): adhesive = embeds, film = dielectric outside the outermost copper. */
function flexRole(L: Stackup['layers'], i: number): FlexRole | null {
  const l = L[i];
  if (!l || l.kind !== 'dielectric') return null;
  if (l.embeds) return 'glue';
  const cu = L.flatMap((x, k) => (x.kind === 'copper' ? [k] : []));
  const first = cu[0] ?? -1, last = cu[cu.length - 1] ?? L.length;
  return i < first || i > last ? 'film' : null;
}

export interface SlabRoles { base: (FlexRole | null)[]; cover: (FlexRole | null)[] }

/**
 * Maps each slab of the cross-section back to its stackup layer (the walk of buildCrossSection: slabs are the
 * layers outward from the trace, minus embedded adhesive that vanished) and returns its flex role.
 */
export function slabRoles(s: Stackup, layerId: string, xs: CrossSection): SlabRoles {
  const L = s.layers;
  const i = L.findIndex((l) => l.id === layerId);
  const side = (slabs: CrossSection['base'], dir: -1 | 1): (FlexRole | null)[] => {
    const out: (FlexRole | null)[] = [];
    let k = 0;
    for (let j = i + dir; i >= 0 && j >= 0 && j < L.length && k < slabs.length; j += dir) {
      const l = L[j];
      const label = l.kind === 'dielectric' ? l.material : `${l.name} (cut out)`;
      if (slabs[k].label !== label) continue; // dropped layer (no adhesive left over the trace)
      out.push(flexRole(L, j));
      k++;
    }
    while (out.length < slabs.length) out.push(null);
    return out;
  };
  const baseDir: -1 | 1 = xs.flipped ? -1 : 1;
  return { base: side(xs.base, baseDir), cover: side(xs.cover, (baseDir === 1 ? -1 : 1)) };
}

interface Props {
  xs: CrossSection; line: LineGeom; names: RefNames; unit: Unit;
  /** Optional: lets coverlay film and copper-embedding adhesive bands be drawn in their own colours. */
  stackup?: Stackup; layerId?: string;
}

/** Schematic cross-section of the line being calculated (inline SVG, CSS-token colours). */
export function CrossSectionDiagram({ xs, line, names, unit, stackup, layerId }: Props) {
  const theme = useThemeVersion();
  const [box, measured] = useWidth<HTMLDivElement>();
  const hatch = `xs-hatch-${useId().replace(/[^\w-]/g, '')}`;
  const diff = line.S != null && line.S > 0;
  const cpw = line.G != null && line.G > 0;
  const title = topologyLabel(xs.topology, diff, cpw);
  const flex = useMemo(() => (stackup && layerId ? flexInfo(stackup, layerId, xs.flipped) : null), [stackup, layerId, xs.flipped]);
  const roles = useMemo(() => (stackup && layerId ? slabRoles(stackup, layerId, xs) : undefined), [stackup, layerId, xs]);
  const VW = measured > 0 ? Math.max(300, Math.min(900, measured)) : VW0;

  const svg = useMemo(() => {
    const narrow = VW < 480;
    const HALF = narrow ? Math.round((VW - 96) / 2) : Math.min(260, Math.round((VW - 248) / 2));
    const CX = VW - HALF - 4;
    const rows = compactRows(stackRows(xs, names, roles));
    const tops: number[] = [];
    let y = 4;
    for (const r of rows) { tops.push(y); y += rowHeight(r); }
    const VH = y + 4;
    const ti = rows.findIndex((r) => r.kind === 'trace');
    const tTop = tops[ti], tBot = tTop + rowHeight(rows[ti]);
    const baseAtBottom = !xs.flipped;
    const yBase = baseAtBottom ? tBot : tTop, yNarrow = baseAtBottom ? tTop : tBot;

    // horizontal scale (mm → px)
    const W = line.W, Sg = diff ? (line.S as number) : 0, G = cpw ? (line.G as number) : 0;
    const xb = diff ? Sg / 2 + W : W / 2;
    const sx = Math.min((2 * HALF - 40) / (2 * (xb + G)), (narrow ? 0.62 : 0.45) * HALF / xb);
    const X = (x: number) => CX + x * sx;
    const inset = line.Wtop != null && line.Wtop < W ? ((W - line.Wtop) / 2) : 0;
    const poly = (x0: number, x1: number, d0: number, d1: number) =>
      `${X(x0)},${yBase} ${X(x1)},${yBase} ${X(x1) - d1 * sx},${yNarrow} ${X(x0) + d0 * sx},${yNarrow}`;
    const traces = diff ? [[-xb, -Sg / 2], [Sg / 2, xb]] : [[-xb, xb]];
    const shapes: string[] = traces.map(([a, b]) => poly(a, b, inset, inset));
    const left = CX - HALF + 4, right = VW - 4;
    if (cpw) {
      // GND edges follow the trace profile: the inner edge moves outward toward the narrow side.
      shapes.push(`${left},${yBase} ${X(-xb - G)},${yBase} ${X(-xb - G) - inset * sx},${yNarrow} ${left},${yNarrow}`);
      shapes.push(`${X(xb + G)},${yBase} ${right},${yBase} ${right},${yNarrow} ${X(xb + G) + inset * sx},${yNarrow}`);
    }
    const mask = xs.outer && xs.coverMask ? xs.coverMask : null;

    // dimension lines, on the base side (W, S and G are base widths)
    const dimY = baseAtBottom ? yBase + 9 : yBase - 9;
    // labels alternate between two text rows so narrow neighbouring spans do not collide
    const txtY = (k: number) => (baseAtBottom ? yBase + 20 + 11 * (k % 2) : yBase - 20 - 11 * (k % 2));
    const num = (v: number) => lenText(v, unit).replace(/ \S+$/, ''); // the unit is in the caption
    const dims: { x0: number; x1: number; text: string }[] = [];
    if (diff) dims.push({ x0: X(-Sg / 2), x1: X(Sg / 2), text: `S ${num(Sg)}` });
    dims.push({ x0: X(diff ? Sg / 2 : -xb), x1: X(xb), text: `W ${num(W)}` });
    if (cpw) dims.push({ x0: X(xb), x1: X(xb + G), text: `G ${num(G)}` });

    /** Band label: one line on a wide drawing, name over values on a narrow one. */
    const label = (y0: number, h: number, head: string, rest: string, cls: string) => (narrow
      ? (
        <text x={LX} y={y0 + h / 2 - 7} dominantBaseline="central" className={cls}>
          {head}{' '}<tspan x={LX} dy={14}>{rest}</tspan>
        </text>
      )
      : <text x={LX} y={y0 + h / 2} dominantBaseline="central" className={cls}>{`${head} · ${rest}`}</text>);

    let tone = 0;
    return (
      <svg viewBox={`0 0 ${VW} ${VH}`} width="100%" role="img" aria-label={`${title} cross-section`} className="xs-svg">
        <defs>
          <pattern id={hatch} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="7" className="xs-hatchline" />
          </pattern>
        </defs>
        {rows.map((r, k) => {
          const y0 = tops[k], h = rowHeight(r), mid = y0 + h / 2;
          switch (r.kind) {
            case 'plane':
              return (
                <g key={k}>
                  <rect x={0} y={y0} width={VW} height={h} style={S('--cu-plane')} />
                  <text x={LX} y={mid} dominantBaseline="central" className="xs-plane">{r.name}</text>
                </g>
              );
            case 'air':
              return (
                <g key={k}>
                  <rect x={0} y={y0} width={VW} height={h} style={S('--xs-air')} />
                  <text x={LX} y={mask && !r.open ? y0 + 12 : mid} dominantBaseline="central" className="xs-lbl muted">{r.open ? 'open · air' : 'air'}</text>
                  {mask && !r.open && (
                    <text x={LX} y={y0 + 28} dominantBaseline="central" className="xs-lbl muted">{`mask ${lenText(mask.t, unit)} · εr ${erText(mask.er)}`}</text>
                  )}
                </g>
              );
            case 'mask':
              return (
                <g key={k}>
                  <rect x={0} y={y0} width={VW} height={h} style={S('--xs-mask')} />
                  <text x={LX} y={mid} dominantBaseline="central" className="xs-lbl xs-onmask">{`mask ${lenText(r.t, unit)} · εr ${erText(r.er)}`}</text>
                </g>
              );
            case 'slab': {
              const f = r.flex ?? null;
              const t = f === 'film' ? '--xs-film' : f === 'glue' ? '--xs-glue' : tone++ % 2 ? '--xs-diel-b' : '--xs-diel-a';
              return (
                <g key={k} className={f ? `xs-${f}` : undefined}>
                  <rect x={0} y={y0} width={VW} height={h} style={S(t)} />
                  {f === 'glue' && <rect x={0} y={y0} width={VW} height={h} fill={`url(#${hatch})`} />}
                  {r.cut && <rect x={1} y={y0 + 1} width={VW - 2} height={h - 2} className="xs-cut" />}
                  {label(y0, h, r.label, `${lenText(r.t, unit)} · εr ${erText(r.er)}`, 'xs-lbl')}
                </g>
              );
            }
            case 'more':
              return (
                <g key={k}>
                  <rect x={0} y={y0} width={VW} height={h} style={S('--xs-diel-b')} />
                  <rect x={1} y={y0 + 1} width={VW - 2} height={h - 2} className="xs-cut" />
                  <text x={LX} y={mid} dominantBaseline="central" className="xs-lbl">{`… ${r.n} layers to surface · ${lenText(r.t, unit)}`}</text>
                </g>
              );
            case 'trace': {
              const ff = xs.outer ? null : flex?.fill ?? null;
              const fill = xs.outer ? '--xs-air' : ff?.kind === 'glue' ? '--xs-glue' : ff?.kind === 'film' ? '--xs-film' : '--xs-diel-a';
              return (
                <g key={k} className={ff ? `xs-${ff.kind}` : undefined}>
                  <rect x={0} y={y0} width={VW} height={h} style={S(fill)} />
                  {ff?.kind === 'glue' && <rect x={0} y={y0} width={VW} height={h} fill={`url(#${hatch})`} />}
                  {mask && <rect x={0} y={baseAtBottom ? y0 + h - 4 : y0} width={VW} height={4} style={S('--xs-mask')} />}
                  <text x={LX} y={mid} dominantBaseline="central" className="xs-lbl muted">
                    {`T ${lenText(r.T, unit)}${ff && !narrow ? ` · in ${ff.name}` : ''}`}
                  </text>
                </g>
              );
            }
          }
        })}
        {mask && shapes.map((p, k) => <polygon key={`m${k}`} points={p} className="xs-maskline" />)}
        {shapes.map((p, k) => <polygon key={`c${k}`} points={p} className="xs-cu" />)}
        {dims.map((d, k) => (
          <g key={`d${k}`} className="xs-dim">
            <line x1={d.x0} y1={dimY} x2={d.x1} y2={dimY} />
            <path d={`M${d.x0 + 4},${dimY - 3} L${d.x0},${dimY} L${d.x0 + 4},${dimY + 3} M${d.x1 - 4},${dimY - 3} L${d.x1},${dimY} L${d.x1 - 4},${dimY + 3}`} />
            <text x={(d.x0 + d.x1) / 2} y={txtY(k)} textAnchor="middle" dominantBaseline="central">{d.text}</text>
          </g>
        ))}
      </svg>
    );
    // theme: CSS variables re-resolve on their own, but redraw on theme change as the owner asked
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [xs, line.W, line.S, line.G, line.Wtop, names.above, names.below, unit, diff, cpw, title, theme, VW, flex, roles, hatch]);

  return (
    <figure className="xsdiag" aria-label="Cross-section">
      <figcaption className="xs-head">
        <span className="xs-title">{title}</span>
        <span className="hint">not to scale · {unitSuffix(unit)}</span>
      </figcaption>
      <div className="xs-box" ref={box}>{svg}</div>
    </figure>
  );
}
