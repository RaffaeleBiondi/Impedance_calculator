import type { Stackup } from '../model/stackup';
import type { Unit } from '../model/units';
import { lenText } from './lenText';

interface Props {
  stackup: Stackup;
  unit: Unit;
  selected: string;
  refs: { above: string | null; below: string | null };
  onSelect: (id: string) => void;
}

const H = 340; // px for the whole board; thin layers get a minimum height so they stay visible and clickable

/**
 * The stackup drawn as coloured bars, top to bottom, height following thickness (with a floor for thin layers).
 * Copper that can carry a signal is a button: clicking it calculates on that layer.
 */
export function StackVisual({ stackup, unit, selected, refs, onSelect }: Props) {
  const L = stackup.layers;
  const total = L.reduce((a, l) => a + l.t, 0) + stackup.maskTop.t + stackup.maskBottom.t || 1;
  const h = (t: number, min: number) => Math.max(min, Math.round((t / total) * H));
  const cu = L.flatMap((l, i) => (l.kind === 'copper' ? [i] : []));
  const first = cu[0] ?? -1, last = cu[cu.length - 1] ?? L.length;

  const mask = (side: 'top' | 'bottom') => {
    const m = side === 'top' ? stackup.maskTop : stackup.maskBottom;
    if (!(m.t > 0)) return null;
    return (
      <li className="sv-row" key={`mask-${side}`}>
        <span className="sv-bar sv-mask" style={{ height: h(m.t, 14) }} />
        <span className="sv-lbl muted">mask · {lenText(m.t, unit)}</span>
      </li>
    );
  };

  return (
    <div className="stackvis">
      <ol className="sv" aria-label="Stackup drawing">
        {mask('top')}
        {L.map((l, i) => {
          if (l.kind === 'dielectric') {
            const flex = l.embeds ? 'glue' : i < first || i > last ? 'film' : l.type;
            return (
              <li className={`sv-row sv-di sv-${flex}`} key={l.id} data-flex={flex === 'glue' || flex === 'film' ? flex : undefined}>
                <span className="sv-bar" style={{ height: h(l.t, 14) }} />
                <span className="sv-lbl muted">{l.material} · {lenText(l.t, unit)}{l.embeds ? ' · embeds Cu' : ''}</span>
              </li>
            );
          }
          const sel = l.id === selected;
          const ref = l.id === refs.above || l.id === refs.below;
          const tag = sel ? <span className="sv-tag sel">signal</span> : ref ? <span className="sv-tag">ref</span> : null;
          const body = (
            <>
              <span className={`sv-bar sv-cu sv-${l.role}`} style={{ height: h(l.t, 18) }} />
              <span className="sv-lbl"><strong>{l.name}</strong> {lenText(l.t, unit)} {tag}</span>
            </>
          );
          return (
            <li className={`sv-row sv-curow${sel ? ' on' : ''}`} key={l.id}>
              {l.role === 'plane'
                ? <span className="sv-cuwrap">{body}</span>
                : (
                  <button type="button" className="sv-cuwrap" aria-pressed={sel} aria-label={`Calculate on ${l.name}`} onClick={() => onSelect(l.id)}>
                    {body}
                  </button>
                )}
            </li>
          );
        })}
        {mask('bottom')}
      </ol>
      <p className="hint sv-total">Total {lenText(total, unit)}</p>
      <ul className="hint sv-legend" aria-label="Drawing legend">
        <li><span className="sv-key sv-cu sv-plane" />plane</li>
        <li><span className="sv-key sv-cu sv-signal" />signal</li>
        <li><span className="sv-key sv-cu sv-mixed" />mixed (signal + pour)</li>
        {L.some((l) => l.kind === 'dielectric' && l.embeds) && <li><span className="sv-key sv-key-glue" />adhesive around Cu</li>}
      </ul>
    </div>
  );
}
