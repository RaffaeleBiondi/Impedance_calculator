// @vitest-environment jsdom
import { describe, it, expect, beforeAll } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Results, chipClass } from '../../src/ui/Results';
import { analyze, type AnalyzeResult } from '../../src/solver/engine';
import { exampleStackup } from '../../src/model/example';
import { defaultAppState, type CalcState } from '../../src/state/types';

beforeAll(() => {
  // jsdom has no canvas: the field plot must cope with a null context.
  HTMLCanvasElement.prototype.getContext = (() => null) as never;
});

const seRes: AnalyzeResult = analyze({
  stackup: exampleStackup(), sel: { layerId: 'cu5', refAbove: 'cu4', refBelow: 'cu6' },
  line: { type: 'se', W: 0.135, etch: false }, q: 1, freqGHz: 1,
});
const oddRes: AnalyzeResult = analyze({
  stackup: exampleStackup(), sel: { layerId: 'cu5', refAbove: null, refBelow: null },
  line: { type: 'diff', W: 0.125, S: 0.3, etch: false }, q: 1, freqGHz: 1,
});

const calc = (over: Partial<CalcState> = {}): CalcState => ({ ...defaultAppState().calc, ...over });
const names = { layer: 'In5.Cu', above: 'In4.Cu', below: 'In6.Cu' };

function show(result: AnalyzeResult, c: CalcState) {
  const line = { W: c.W, S: c.type === 'diff' ? c.S : undefined, G: c.cpw ? c.G : null };
  return render(<Results result={result} line={line} calc={c} unit="mm" names={names} />);
}

describe('Results', () => {
  it('fixtures solved', () => {
    expect(seRes.ok).toBe(true);
    expect(oddRes.ok && oddRes.kind === 'diff' && oddRes.oddOnly).toBe(true);
  });

  it('shows no Delay or Skew rows without lengths', () => {
    show(seRes, calc({ L1: null, L2: null }));
    expect(screen.queryByText('Delay')).toBeNull();
    expect(screen.queryByText('Skew')).toBeNull();
    expect(screen.getByText('Z0')).toBeInTheDocument();
  });

  it('shows Delay with L1 and Skew with L1 and L2', () => {
    const { unmount } = show(seRes, calc({ L1: 100, L2: null }));
    expect(screen.getByText('Delay')).toBeInTheDocument();
    expect(screen.queryByText('Skew')).toBeNull();
    unmount();
    show(seRes, calc({ L1: 100, L2: 90 }));
    expect(screen.getByText('Delay')).toBeInTheDocument();
    expect(screen.getByText('Skew')).toBeInTheDocument();
  });

  it('hides Zeven/Zcm for an odd-only pair and explains why', () => {
    show(oddRes, calc({ type: 'diff', W: 0.125, S: 0.3, target: 100, refAbove: null, refBelow: null }));
    expect(screen.getByText('Zdiff')).toBeInTheDocument();
    expect(screen.getByText('Zodd')).toBeInTheDocument();
    expect(screen.queryByText('Zeven')).toBeNull();
    expect(screen.queryByText('Zcm')).toBeNull();
    expect(screen.getByText(/odd mode only/i)).toBeInTheDocument();
    expect(screen.getByText(/even mode has no return path/i)).toBeInTheDocument();
  });

  it('colours the deviation chip as in the original (ok / warn / bad)', () => {
    expect(chipClass(0.04, 5)).toBe('ok');
    expect(chipClass(-0.05, 5)).toBe('ok');
    expect(chipClass(0.07, 5)).toBe('warn');
    expect(chipClass(-0.1, 5)).toBe('warn');
    expect(chipClass(0.11, 5)).toBe('bad');
    const z = seRes.ok && seRes.kind === 'se' ? seRes.r.Z0 : NaN;
    const chip = (t: number) => {
      const { unmount, container } = show(seRes, calc({ target: t, tol: 5 }));
      const c = container.querySelector('.devchip') as HTMLElement;
      const cls = c.className;
      unmount();
      return cls;
    };
    expect(chip(z)).toContain('ok');
    expect(chip(z / 1.07)).toContain('warn');
    expect(chip(z / 1.2)).toContain('bad');
  });

  it('shows loss and fab-minimum chips', () => {
    show(seRes, calc({ W: 0.135, fmin: 0.15 }));
    expect(screen.getByText(/dB\/m/)).toBeInTheDocument();
    expect(screen.getByText(/W < 0\.150/)).toBeInTheDocument();
  });

  it('shows the topology label once (the diagram title)', () => {
    show(seRes, calc());
    expect(screen.getAllByText('Asymmetric stripline').length).toBe(1);
  });

  it('collapses the open sides in the geometry line and keeps the full line in a closed details', () => {
    const { container } = show(oddRes, calc({ type: 'diff', W: 0.125, S: 0.3, target: 100, refAbove: null, refBelow: null }));
    const geo = container.querySelector('p.geo') as HTMLElement;
    expect(geo.textContent).toMatch(/layers to surface/);
    expect((geo.textContent!.match(/cut out/g) ?? []).length).toBeLessThanOrEqual(2);
    const full = screen.getByText('Full stack').closest('details') as HTMLDetailsElement;
    expect(full.open).toBe(false);
    expect(full.textContent).toMatch(/In1\.Cu \(cut out\)/);
  });

  it('labels the loss with the frequency it was solved at', () => {
    show(seRes, calc({ freqGHz: 5 }));
    expect(screen.getByText('Loss @ 5 GHz')).toBeInTheDocument();
    const { container } = render(<Results result={seRes} line={{ W: 0.135 }} calc={calc({ freqGHz: 5 })} unit="mm" names={names} freqGHz={1} />);
    expect(container.textContent).toContain('Loss @ 1 GHz');
  });

  describe('conductor loss', () => {
    const cond = { rdcOhmPerM: 4.2, racOhmPerM: 9, rOhmPerM: 9.93, lossDbPerM: 1.5, skinUm: 2.1, method: 'wheeler' as const, notes: ['Wheeler note'] };
    const withCond = (r: AnalyzeResult, c: object = cond): AnalyzeResult => ({ ...r, cond: c } as AnalyzeResult);
    const seC = withCond(seRes), diffC = withCond(analyze({
      stackup: exampleStackup(), sel: { layerId: 'cu5', refAbove: 'cu4', refBelow: 'cu6' },
      line: { type: 'diff', W: 0.125, S: 0.3, etch: false }, q: 1, freqGHz: 1,
    }));
    const tile = (label: string) => screen.getByText(label).nextElementSibling!.textContent;

    it('shows dielectric, conductor and total loss and R(f), Rdc for a single-ended line', () => {
      show(seC, calc({ freqGHz: 1, L1: null }));
      const diel = (seRes as { lossDbPerM: number }).lossDbPerM;
      expect(tile('Dielectric loss @ 1 GHz')).toContain(`${diel.toFixed(2)} dB/m`);
      expect(tile('Conductor loss @ 1 GHz')).toMatch(/^1\.50 dB\/m · 0\.038 dB\/in$/);
      expect(tile('Total loss @ 1 GHz')).toBe(`${(diel + 1.5).toFixed(2)} dB/m`);
      expect(tile('R(1 GHz)')).toBe('9.93 Ω/m');
      expect(tile('Rdc')).toBe('4.20 Ω/m');
      expect(screen.queryByText('Loss over L1')).toBeNull();
      expect(screen.queryByText('R over L1')).toBeNull();
      expect(screen.getByText('Assumptions (' + ((seRes as { xs: { notes: string[] } }).xs.notes.length + 1) + ')')).toBeInTheDocument();
    });

    it('adds the lengths-based tiles when L1 is set', () => {
      show(seC, calc({ freqGHz: 1, L1: 100 }));
      const diel = (seRes as { lossDbPerM: number }).lossDbPerM;
      expect(tile('Loss over L1')).toBe(`${((diel + 1.5) * 0.1).toFixed(3)} dB`);
      expect(tile('R over L1')).toBe('0.993 Ω · Rdc 0.420 Ω');
    });

    it('says per trace for a pair', () => {
      show(diffC, calc({ type: 'diff', freqGHz: 1, L1: null }));
      expect(tile('R(1 GHz) per trace')).toBe('9.93 Ω/m');
      expect(tile('Rdc per trace')).toBe('4.20 Ω/m');
    });

    it('says per trace for R over L1 of a pair', () => {
      show(diffC, calc({ type: 'diff', freqGHz: 1, L1: 100 }));
      expect(tile('R over L1 per trace')).toBe('0.993 Ω · Rdc 0.420 Ω');
      expect(screen.queryByText('R over L1')).toBeNull();
      expect(screen.getByText('Loss over L1')).toBeInTheDocument();
    });

    it("marks method 'dc' and lists the notes once", () => {
      const dc = withCond(seRes, { ...cond, racOhmPerM: NaN, rOhmPerM: 4.2, method: 'dc', notes: ['dup', 'dup'] });
      const { container } = show(dc, calc({ freqGHz: 1 }));
      const li = [...container.querySelectorAll('details.more li')].map((l) => l.textContent);
      expect(li.filter((t) => t === 'dup')).toHaveLength(1);
      expect(li.some((t) => /DC resistance only/.test(t ?? ''))).toBe(true);
      expect(tile('R(1 GHz)')).toBe('4.20 Ω/m');
    });
  });
});
