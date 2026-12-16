import type { AnalyzeResult } from '../solver/engine';
import { delayPs, skewPs } from '../solver/derived';
import type { CalcState } from '../state/types';
import type { Unit } from '../model/units';
import { CrossSectionDiagram, geometryLine } from './CrossSectionDiagram';
import { FieldPlot } from './FieldPlot';
import { lenText } from './lenText';
import { IconWarn } from './icons';

/** Deviation chip class as in the original page: within tol ok, within 2·tol warn, beyond bad (dev is a fraction, tol in %). */
export function chipClass(dev: number, tolPct: number): 'ok' | 'warn' | 'bad' {
  const ad = Math.abs(dev), t = tolPct / 100;
  return ad <= t + 1e-12 ? 'ok' : ad <= 2 * t + 1e-12 ? 'warn' : 'bad';
}

const fmt = (v: number | undefined, n = 1): string => (v == null || !Number.isFinite(v) ? '–' : v.toFixed(n));
const IN_PER_M = 0.0254;

interface Props {
  result: AnalyzeResult | null;
  /** The line the result was solved for (base widths). */
  line: { W: number; S?: number; G?: number | null };
  calc: CalcState;
  unit: Unit;
  names: { layer: string; above: string | null; below: string | null };
  /** Frequency the loss was computed at (defaults to calc.freqGHz). */
  freqGHz?: number;
  /** Draw the cross-section here (default). The calculator draws it next to its inputs and passes false. */
  diagram?: boolean;
}

export function Results({ result, line, calc, unit, names, freqGHz, diagram = true }: Props) {
  if (result && !result.ok) return <div className="msg bad" role="alert">{result.error}</div>;
  const diff = result?.kind === 'diff';
  const z = !result ? NaN : result.kind === 'se' ? result.r.Z0 : result.r.Zdiff;
  const dev = (z - calc.target) / calc.target;
  const chip = Number.isFinite(dev) ? chipClass(dev, calc.tol) : 'idle';

  const items: [string, string][] = [];
  let tpd = NaN;
  let oddOnly = false;
  if (result?.kind === 'se') {
    const r = result.r;
    tpd = r.tpd;
    items.push(['εeff', fmt(r.eeff, 2)], ['tpd', `${fmt(r.tpd, 2)} ps/mm`],
      ['C', `${fmt((r.tpd / r.Z0) * 1000, 0)} pF/m`], ['L', `${fmt((r.tpd * r.Z0) / 1000, 3)} nH/mm`]);
  } else if (result?.kind === 'diff') {
    const r = result.r;
    tpd = r.tpdOdd;
    oddOnly = result.oddOnly;
    items.push(['Zodd', `${fmt(r.Zodd)} Ω`]);
    if (!oddOnly) items.push(['Zeven', `${fmt(r.Zeven)} Ω`], ['Zcm', `${fmt(r.Zcm)} Ω`]);
    items.push(['εeff odd', fmt(r.eodd, 2)], ['tpd', `${fmt(r.tpdOdd, 2)} ps/mm`]);
    if (!oddOnly) items.push(['Coupling', fmt(r.kb, 3)]);
  }
  const condNotes: string[] = [];
  if (result?.ok && result.lossDbPerM != null) {
    const f = +(freqGHz ?? calc.freqGHz).toFixed(3);
    const dbm = (v: number) => `${fmt(v, 2)} dB/m · ${fmt(v * IN_PER_M, 3)} dB/in`;
    const cond = result.cond;
    items.push([cond ? `Dielectric loss @ ${f} GHz` : `Loss @ ${f} GHz`, dbm(result.lossDbPerM)]);
    if (cond) {
      const per = diff ? ' per trace' : '';
      const total = result.lossDbPerM + cond.lossDbPerM;
      items.push([`Conductor loss @ ${f} GHz`, dbm(cond.lossDbPerM)], [`Total loss @ ${f} GHz`, `${fmt(total, 2)} dB/m`],
        [`R(${f} GHz)${per}`, `${fmt(cond.rOhmPerM, 2)} Ω/m`], [`Rdc${per}`, `${fmt(cond.rdcOhmPerM, 2)} Ω/m`]);
      if (calc.L1 != null) {
        const m = calc.L1 / 1000;
        items.push(['Loss over L1', `${fmt(total * m, 3)} dB`],
          [`R over L1${per}`, `${fmt(cond.rOhmPerM * m, 3)} Ω · Rdc ${fmt(cond.rdcOhmPerM * m, 3)} Ω`]);
      }
      if (cond.method === 'dc') condNotes.push('Skin depth ≥ T/2: conductor loss from DC resistance only');
      condNotes.push(...cond.notes);
    }
  }
  if (result?.ok && Number.isFinite(tpd) && calc.L1 != null) {
    items.push(['Delay', `${fmt(delayPs(tpd, calc.L1), 1)} ps`]);
    if (calc.L2 != null) items.push(['Skew', `${fmt(skewPs(tpd, calc.L1, calc.L2), 1)} ps`]);
  }

  const fab: { text: string; cls: 'bad' | 'warn' }[] = [];
  const lim = lenText(calc.fmin, unit);
  if (line.W < calc.fmin - 1e-9) fab.push({ text: `W < ${lim}`, cls: 'bad' });
  if (diff && line.S != null && line.S < calc.fmin - 1e-9) fab.push({ text: `gap < ${lim}`, cls: 'bad' });
  if (line.G != null && line.G < calc.fmin - 1e-9) fab.push({ text: `G < ${lim}`, cls: 'warn' });

  const xs = result?.ok ? result.xs : null;
  const geom = { W: line.W, S: diff ? line.S : undefined, G: line.G ?? null, Wtop: result?.ok ? result.wtop : undefined };
  const notes = xs ? [...new Set([...xs.notes, ...condNotes])] : [];
  const refNames = { above: names.above, below: names.below };

  const tgt = +calc.target.toFixed(2);
  return (
    <div className="results">
      <div className={`zcard ${chip}`}>
        <div className="big">
          <span className="lbl">{diff ? 'Zdiff' : 'Z0'}</span>
          <span className="val">{fmt(z)}<small>Ω</small></span>
        </div>
        <div className="zside">
          <span className={`chip devchip ${chip}`}>
            {Number.isFinite(dev) ? `${dev >= 0 ? '+' : ''}${(dev * 100).toFixed(1)} % vs ${tgt} Ω` : '–'}
          </span>
          <TolBar z={z} target={calc.target} tolPct={calc.tol} />
        </div>
      </div>
      {items.length > 0 && (
        <div className="kv">
          {items.map(([k, v]) => <div key={k} className="tile"><span>{k}</span><span>{v}</span></div>)}
        </div>
      )}
      {(fab.length > 0 || oddOnly) && (
        <div className="row wrap chips">
          {fab.map((f) => <span key={f.text} className={`chip ${f.cls}`}><IconWarn />{f.text}</span>)}
          {oddOnly && <span className="chip warn">Odd mode only</span>}
        </div>
      )}
      {oddOnly && (
        <details className="more">
          <summary>Why?</summary>
          <p className="hint">No reference plane or coplanar GND: the even mode has no return path, so Zeven and Zcm are not defined. Zdiff = 2·Zodd still holds.</p>
        </details>
      )}
      {xs && (
        <>
          {xs.warnings.map((w) => <p key={w} className="warnline"><IconWarn /><span>{w}</span></p>)}
          {result?.ok && (
            <FieldPlot
              result={result}
              line={geom}
              names={{ base: xs.flipped ? names.above : names.below, cover: xs.flipped ? names.below : names.above }}
            />
          )}
          {diagram && <CrossSectionDiagram xs={xs} line={geom} names={refNames} unit={unit} />}
          <p className="geo">
            {geometryLine(xs, refNames, unit)}
            {geom.Wtop != null ? ` · W_top ${lenText(geom.Wtop, unit)}` : ''}
          </p>
          {geometryLine(xs, refNames, unit, false) !== geometryLine(xs, refNames, unit) && (
            <details className="more">
              <summary>Full stack</summary>
              <p className="geo">{geometryLine(xs, refNames, unit, false)}</p>
            </details>
          )}
          {notes.length > 0 && (
            <details className="more">
              <summary>Assumptions ({notes.length})</summary>
              <ul className="hint">{notes.map((n) => <li key={n}>{n}</li>)}</ul>
            </details>
          )}
        </>
      )}
    </div>
  );
}

/** Where Z sits against the target: a ±2·tol scale with the ±tol window shaded (decorative; the chip carries the number). */
function TolBar({ z, target, tolPct }: { z: number; target: number; tolPct: number }) {
  const span = 2 * tolPct / 100;
  const pos = Number.isFinite(z) ? Math.max(0, Math.min(1, 0.5 + (z - target) / target / (2 * span))) : null;
  return (
    <svg className="tolbar" viewBox="0 0 100 14" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <rect x={0} y={5} width={100} height={4} rx={2} className="tb-track" />
      <rect x={25} y={5} width={50} height={4} className="tb-band" />
      <line x1={50} x2={50} y1={2} y2={12} className="tb-target" />
      {pos !== null && <rect x={pos * 100 - 1.5} y={0} width={3} height={14} rx={1} className="tb-mark" />}
    </svg>
  );
}
