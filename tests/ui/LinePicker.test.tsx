// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';

vi.mock('../../src/ui/usePool', () => ({
  usePool: () => ({ run: vi.fn(() => ({ promise: new Promise(() => {}), cancel: vi.fn() })), runBatch: vi.fn(), dispose: vi.fn() }),
}));

import { StoreProvider } from '../../src/state/store';
import { defaultAppState } from '../../src/state/types';
import { Calculator } from '../../src/ui/Calculator';
import { LinePicker } from '../../src/ui/LinePicker';

beforeAll(() => { HTMLCanvasElement.prototype.getContext = (() => null) as never; });

const pressed = (name: string) => screen.getByRole('button', { name }).getAttribute('aria-pressed');

describe('LinePicker', () => {
  it('reports the line type and the coplanar toggle separately', () => {
    const onType = vi.fn(), onCpw = vi.fn();
    render(<LinePicker diff={false} cpw={false} onType={onType} onCpw={onCpw} />);
    expect(within(screen.getByRole('group', { name: 'Line type' })).getAllByRole('button')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Differential' }));
    expect(onType).toHaveBeenCalledWith('diff');
    fireEvent.click(screen.getByRole('button', { name: 'Coplanar GND' }));
    expect(onCpw).toHaveBeenCalledWith(true);
    expect(onType).toHaveBeenCalledTimes(1);
  });

  it('in the calculator: pair swaps the 50/100 Ω target, coplanar combines with either type', () => {
    render(<StoreProvider initial={defaultAppState()}><Calculator /></StoreProvider>);
    expect(pressed('Single-ended')).toBe('true');
    expect(screen.queryByLabelText('Gap S')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Differential' }));
    expect(pressed('Differential')).toBe('true');
    expect(screen.getByLabelText('Target impedance')).toHaveValue('100');
    expect(screen.getByLabelText('Gap S')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Coplanar GND' }));
    expect(pressed('Coplanar GND')).toBe('true');
    expect(pressed('Differential')).toBe('true');
    expect(screen.getByLabelText('Coplanar gap G')).toBeInTheDocument();
    expect(screen.getByText('Asymmetric stripline + CPWG, edge-coupled pair')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Single-ended' }));
    expect(screen.getByLabelText('Target impedance')).toHaveValue('50');
    expect(pressed('Coplanar GND')).toBe('true');
    expect(screen.queryByLabelText('Gap S')).toBeNull();
  });

  it('draws the cross-section from the inputs before any result arrives', () => {
    render(<StoreProvider initial={defaultAppState()}><Calculator /></StoreProvider>);
    expect(screen.getByRole('img', { name: 'Asymmetric stripline cross-section' })).toBeInTheDocument();
    expect(screen.getByText(/^W 0\.135/)).toBeInTheDocument();
  });
});
