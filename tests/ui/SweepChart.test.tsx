// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { SweepChart } from '../../src/ui/SweepChart';

const pts = [0.1, 0.15, 0.2].map((x, i) => ({ x, z: 60 - 5 * i }));

describe('SweepChart keyboard readout', () => {
  it('is focusable and steps through the points with the arrow keys', () => {
    render(<SweepChart points={pts} target={50} tolPct={5} fmin={0.125} unit="mm" xName="W" />);
    const chart = screen.getByRole('img', { name: 'Z sweep chart' });
    expect(chart).toHaveAttribute('tabindex', '0');
    fireEvent.keyDown(chart, { key: 'ArrowRight' });
    expect(screen.getAllByText('W 0.1 mm · 60.00 Ω').length).toBeGreaterThan(0);
    fireEvent.keyDown(chart, { key: 'End' });
    expect(screen.getAllByText('W 0.2 mm · 50.00 Ω').length).toBeGreaterThan(0);
    fireEvent.keyDown(chart, { key: 'ArrowLeft' });
    expect(screen.getAllByText('W 0.15 mm · 55.00 Ω').length).toBeGreaterThan(0);
    fireEvent.blur(chart);
    expect(screen.queryByText(/W 0\.15 mm/)).toBeNull();
  });

  it('draws nothing (no chart image) without points', () => {
    render(<SweepChart points={[]} target={50} tolPct={5} fmin={0.125} unit="mm" xName="W" />);
    expect(screen.queryByRole('img', { name: 'Z sweep chart' })).toBeNull();
  });
});
