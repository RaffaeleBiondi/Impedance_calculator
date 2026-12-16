// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { StoreProvider, useStore } from '../../src/state/store';
import { defaultAppState, type AppState } from '../../src/state/types';
import { StackupEditor } from '../../src/ui/StackupEditor';

let state: AppState = defaultAppState();
function Grab() { state = useStore().state; return null; }
const mount = () => render(<StoreProvider initial={defaultAppState()}><Grab /><StackupEditor /></StoreProvider>);

describe('visual stackup', () => {
  it('selects a layer when its bar is clicked, planes included', () => {
    mount();
    const drawing = screen.getByRole('list', { name: 'Stackup drawing' });
    expect(drawing.querySelectorAll('li')).toHaveLength(19 + 2); // 19 layers + both masks
    expect(screen.getByRole('button', { name: 'Calculate on In5.Cu' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Calculate on In1.Cu' }));
    expect(state.calc.layerId).toBe('cu1');
    fireEvent.click(screen.getByRole('button', { name: 'Calculate on F.Cu' }));
    expect(state.calc.layerId).toBe('cu0');
    expect(screen.getByRole('button', { name: 'Calculate on F.Cu' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('shows a top coverlay as film and copper-embedding adhesive bars, and drops the top mask bar', () => {
    const { container } = mount();
    expect(container.querySelector('[data-flex]')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Top coverlay' }));
    const rows = [...screen.getByRole('list', { name: 'Stackup drawing' }).querySelectorAll('li')];
    expect(rows[0].getAttribute('data-flex')).toBe('film');
    expect(rows[1].getAttribute('data-flex')).toBe('glue');
    expect(rows[1].textContent).toMatch(/Coverlay adhesive · 0\.015 mm · embeds Cu/);
    expect(rows[2].textContent).toMatch(/F\.Cu/);
    expect(screen.getByLabelText(`${state.stackup.layers[1].id} embeds copper`)).toBeChecked();
  });

  it('has a legend for the copper roles; the adhesive key appears only with an embedding layer', () => {
    mount();
    const legend = screen.getByRole('list', { name: 'Drawing legend' });
    expect(legend.textContent).toMatch(/plane.*signal.*mixed/);
    expect(legend.textContent).not.toMatch(/adhesive/);
    fireEvent.click(screen.getByRole('button', { name: 'Top coverlay' }));
    expect(screen.getByRole('list', { name: 'Drawing legend' }).textContent).toMatch(/adhesive around Cu/);
  });

  it('loads the flex example from the Load example menu', () => {
    const confirm = window.confirm;
    window.confirm = () => true;
    try {
      mount();
      fireEvent.change(screen.getByLabelText('Load example'), { target: { value: 'fpc-4l' } });
      expect(state.stackup.name).toBe('PCBWay FPC 4L P11 (299 µm)');
      expect(state.calc.layerId).toBe('L2');
    } finally { window.confirm = confirm; }
  });
});
