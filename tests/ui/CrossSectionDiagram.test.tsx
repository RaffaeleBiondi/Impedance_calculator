// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { CrossSectionDiagram, flexInfo } from '../../src/ui/CrossSectionDiagram';
import { reducer } from '../../src/state/reducer';
import { defaultAppState } from '../../src/state/types';
import type { DielectricLayer, Stackup } from '../../src/model/stackup';
import { buildCrossSection } from '../../src/model/crossSection';
import { exampleStackup } from '../../src/model/example';

const xsOf = (layerId: string, a: string | null, b: string | null) => {
  const r = buildCrossSection(exampleStackup(), { layerId, refAbove: a, refBelow: b });
  if (!r.ok) throw new Error(r.error);
  return r.xs;
};

describe('CrossSectionDiagram', () => {
  it('In5.Cu stripline: title, slab label and plane names', () => {
    render(<CrossSectionDiagram xs={xsOf('cu5', 'cu4', 'cu6')} line={{ W: 0.135 }} names={{ above: 'In4.Cu', below: 'In6.Cu' }} unit="mm" />);
    expect(screen.getByText('Asymmetric stripline')).toBeInTheDocument();
    expect(screen.getAllByText(/7628 · 0\.200 mm · εr 4\.35/).length).toBe(1);
    expect(screen.getByText('In4.Cu')).toBeInTheDocument();
    expect(screen.getByText('In6.Cu')).toBeInTheDocument();
    expect(screen.getByText(/not to scale/i)).toBeInTheDocument();
  });

  it('F.Cu microstrip: title, slab label, air and mask', () => {
    render(<CrossSectionDiagram xs={xsOf('cu0', null, 'cu1')} line={{ W: 0.2 }} names={{ above: null, below: 'In1.Cu' }} unit="mm" />);
    expect(screen.getByText('Microstrip')).toBeInTheDocument();
    expect(screen.getAllByText(/2116 · 0\.120 mm · εr 4\.17/).length).toBe(1);
    expect(screen.getByText(/air/i)).toBeInTheDocument();
    expect(screen.getByText(/mask/i)).toBeInTheDocument();
  });

  it('diff CPWG pair with skipped copper: title, dimensions and cut-out', () => {
    render(<CrossSectionDiagram xs={xsOf('cu0', null, 'cu4')} line={{ W: 0.17, S: 0.27, G: 0.3, Wtop: 0.145 }} names={{ above: null, below: 'In4.Cu' }} unit="mm" />);
    expect(screen.getByText('CPWG, edge-coupled pair')).toBeInTheDocument();
    expect(screen.getAllByText(/cut out/).length).toBeGreaterThan(0);
    expect(screen.getByText(/^W 0\.170/)).toBeInTheDocument();
    expect(screen.getByText(/^S 0\.270/)).toBeInTheDocument();
    expect(screen.getAllByText(/^G 0\.300/).length).toBeGreaterThan(0);
  });

  it('open side shows "open" for an inner layer with one reference', () => {
    render(<CrossSectionDiagram xs={xsOf('cu5', null, 'cu6')} line={{ W: 0.135 }} names={{ above: null, below: 'In6.Cu' }} unit="mm" />);
    expect(screen.getByText('Embedded microstrip')).toBeInTheDocument();
    expect(screen.getByText(/open/i)).toBeInTheDocument();
  });

  it('summarises the open sides of a no-reference pair in one band each', () => {
    const { container } = render(<CrossSectionDiagram xs={xsOf('cu5', null, null)} line={{ W: 0.125, S: 0.3 }} names={{ above: null, below: null }} unit="mm" />);
    expect(screen.getAllByText(/layers to surface/).length).toBe(2);
    expect(screen.getAllByText(/cut out/).length).toBeLessThanOrEqual(2);
    const h = Number(container.querySelector('svg')!.getAttribute('viewBox')!.split(' ')[3]);
    expect(h).toBeLessThan(400);
  });
});

describe('CrossSectionDiagram, flex coverlay', () => {
  const withCoverlay = (glueT?: number): Stackup => {
    const s = reducer(defaultAppState(), { type: 'addCoverlay', side: 'top' }).state.stackup;
    if (glueT === undefined) return s;
    return { ...s, layers: s.layers.map((l, i) => (i === 1 ? { ...(l as DielectricLayer), t: glueT } : l)) };
  };
  const xsFor = (s: Stackup) => {
    const r = buildCrossSection(s, { layerId: 'cu0', refAbove: null, refBelow: 'cu1' });
    if (!r.ok) throw new Error(r.error);
    return r.xs;
  };

  it('flexInfo names the film, the adhesive, and the adhesive as the trace-row fill', () => {
    const s = withCoverlay();
    const f = flexInfo(s, 'cu0', false);
    expect([...f.film]).toEqual(['Coverlay PI film']);
    expect([...f.glue]).toEqual(['Coverlay adhesive']);
    expect(f.fill).toEqual({ kind: 'glue', name: 'Coverlay adhesive' });
    expect(flexInfo(exampleStackup(), 'cu5', false)).toEqual({ film: new Set(), glue: new Set(), fill: null });
  });

  it('draws the coverlay film band and the adhesive around the trace (thin adhesive: no band over it)', () => {
    const s = withCoverlay();
    const { container } = render(<CrossSectionDiagram xs={xsFor(s)} line={{ W: 0.135 }} names={{ above: null, below: 'In1.Cu' }} unit="mm" stackup={s} layerId="cu0" />);
    expect(screen.getByText('Embedded microstrip')).toBeInTheDocument();
    expect(container.querySelector('g.xs-film')!.textContent).toMatch(/Coverlay PI film · 0\.013 mm · εr 3\.3/);
    expect(container.querySelectorAll('g.xs-glue')).toHaveLength(1);
    expect(screen.getByText(/T 0\.035 mm · in Coverlay adhesive/)).toBeInTheDocument();
  });

  it('a thicker adhesive also gets its own band over the trace', () => {
    const s = withCoverlay(0.05);
    const { container } = render(<CrossSectionDiagram xs={xsFor(s)} line={{ W: 0.135 }} names={{ above: null, below: 'In1.Cu' }} unit="mm" stackup={s} layerId="cu0" />);
    const glue = [...container.querySelectorAll('g.xs-glue')].map((g) => g.textContent);
    expect(glue).toHaveLength(2);
    expect(glue.some((t) => /Coverlay adhesive · 0\.015 mm · εr 3\.5/.test(t ?? ''))).toBe(true);
  });

  it('without the stackup prop the bands are plain dielectric (unchanged drawing)', () => {
    const s = withCoverlay();
    const { container } = render(<CrossSectionDiagram xs={xsFor(s)} line={{ W: 0.135 }} names={{ above: null, below: 'In1.Cu' }} unit="mm" />);
    expect(container.querySelector('g.xs-film, g.xs-glue')).toBeNull();
  });

  it('bottom coverlay on B.Cu (base above, flipped): film band below and adhesive fill in the trace row', () => {
    const s = reducer(defaultAppState(), { type: 'addCoverlay', side: 'bottom' }).state.stackup;
    const r = buildCrossSection(s, { layerId: 'cu9', refAbove: 'cu8', refBelow: null });
    if (!r.ok) throw new Error(r.error);
    expect(r.xs.flipped).toBe(true);
    expect(flexInfo(s, 'cu9', true).fill).toEqual({ kind: 'glue', name: 'Coverlay adhesive' });
    const { container } = render(<CrossSectionDiagram xs={r.xs} line={{ W: 0.135 }} names={{ above: 'In8.Cu', below: null }} unit="mm" stackup={s} layerId="cu9" />);
    const film = container.querySelector('g.xs-film')!, glue = container.querySelector('g.xs-glue')!;
    expect(film.textContent).toMatch(/Coverlay PI film/);
    expect(glue.textContent).toMatch(/T 0\.035 mm · in Coverlay adhesive/);
    const y = (g: Element) => Number(g.querySelector('rect')!.getAttribute('y'));
    expect(y(film)).toBeGreaterThan(y(glue)); // film is drawn below the trace row
  });

  it('classifies by position, not material name: an inner core named like the coverlay film stays a plain dielectric', () => {
    const s0 = reducer(defaultAppState(), { type: 'addCoverlay', side: 'top' }).state.stackup;
    const s: Stackup = {
      ...s0,
      layers: s0.layers.map((l, i) => (l.kind === 'dielectric' && (i === 0 || i === 3) ? { ...l, material: 'Polyimide' } : l)),
    };
    expect(s.layers[3].kind).toBe('dielectric'); // the core under cu0
    const r = buildCrossSection(s, { layerId: 'cu0', refAbove: null, refBelow: 'cu1' });
    if (!r.ok) throw new Error(r.error);
    const { container } = render(<CrossSectionDiagram xs={r.xs} line={{ W: 0.135 }} names={{ above: null, below: 'In1.Cu' }} unit="mm" stackup={s} layerId="cu0" />);
    const films = [...container.querySelectorAll('g.xs-film')];
    expect(films).toHaveLength(1);
    expect(films[0].textContent).toMatch(/Polyimide · 0\.013 mm/);
    const plain = [...container.querySelectorAll('g.xs-svg g, svg > g')].filter((g) => /^Polyimide/.test(g.textContent ?? '') && !g.classList.contains('xs-film'));
    expect(plain.length).toBeGreaterThanOrEqual(1);
    expect(plain.every((g) => !g.classList.contains('xs-glue'))).toBe(true);
  });
});
