/** Illustrated line-type picker: single-ended / differential (exclusive) and coplanar GND (an independent toggle). */

/** Mini drawing: plane at the bottom, dielectric, trace(s), optional coplanar ground pours (decorative). */
function Mini({ pair, gnd }: { pair: boolean; gnd: boolean }) {
  const traces = pair ? [[20, 34], [42, 56]] : [[31, 45]];
  return (
    <svg className="mini" viewBox="0 0 76 40" aria-hidden="true" focusable="false">
      <rect x={2} y={14} width={72} height={18} rx={1} className="mi-diel" />
      <rect x={2} y={32} width={72} height={5} rx={1} className="mi-plane" />
      {traces.map(([a, b]) => <path key={a} d={`M${a},14 L${b},14 L${b - 2},8 L${a + 2},8 Z`} className="mi-cu" />)}
      {gnd && (
        <>
          <path d="M2,14 L12,14 L10,8 L2,8 Z" className="mi-gnd" />
          <path d={`M64,14 L74,14 L74,8 L66,8 Z`} className="mi-gnd" />
        </>
      )}
    </svg>
  );
}

interface Props {
  diff: boolean;
  cpw: boolean;
  onType: (t: 'se' | 'diff') => void;
  onCpw: (on: boolean) => void;
}

export function LinePicker({ diff, cpw, onType, onCpw }: Props) {
  return (
    <div className="picker">
      <div className="cards" role="group" aria-label="Line type">
        <button type="button" className="card" aria-pressed={!diff} onClick={() => onType('se')}>
          <Mini pair={false} gnd={cpw} /><span>Single-ended</span>
        </button>
        <button type="button" className="card" aria-pressed={diff} onClick={() => onType('diff')}>
          <Mini pair gnd={cpw} /><span>Differential</span>
        </button>
      </div>
      <button type="button" className="card toggle" aria-pressed={cpw} onClick={() => onCpw(!cpw)}>
        <Mini pair={diff} gnd /><span>Coplanar GND</span>
      </button>
    </div>
  );
}
