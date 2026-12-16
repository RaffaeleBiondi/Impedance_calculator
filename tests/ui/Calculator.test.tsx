// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach, beforeAll } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { Job } from '../../src/solver/protocol';

type Pending = { job: Job; resolve: (v: unknown) => void; reject: (e: unknown) => void; cancel: ReturnType<typeof vi.fn> };
const runs: Pending[] = [];
const opts = { rejectOnCancel: true };
const fakePool = {
  run: vi.fn((job: Job) => {
    let resolve!: (v: unknown) => void, reject!: (e: unknown) => void;
    const promise = new Promise((a, b) => { resolve = a; reject = b; });
    const p: Pending = { job, resolve, reject, cancel: vi.fn(() => { if (opts.rejectOnCancel) reject('cancelled'); }) };
    runs.push(p);
    return { promise, cancel: p.cancel };
  }),
  runBatch: vi.fn(),
  dispose: vi.fn(),
};
vi.mock('../../src/ui/usePool', () => ({ usePool: () => fakePool }));

import { StoreProvider } from '../../src/state/store';
import { defaultAppState } from '../../src/state/types';
import { Calculator, DEBOUNCE_MS } from '../../src/ui/Calculator';
import { analyze } from '../../src/solver/engine';

beforeAll(() => { HTMLCanvasElement.prototype.getContext = (() => null) as never; });
beforeEach(() => { runs.length = 0; opts.rejectOnCancel = true; fakePool.run.mockClear(); vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

const mount = () => render(<StoreProvider initial={defaultAppState()}><Calculator /></StoreProvider>);
const tick = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

describe('Calculator', () => {
  it('debounces the analysis and builds the request from state', () => {
    mount();
    tick(DEBOUNCE_MS - 10);
    expect(runs.length).toBe(0);
    tick(20);
    expect(runs.length).toBe(1);
    const j = runs[0].job;
    expect(j.op).toBe('analyze');
    if (j.op !== 'analyze') return;
    expect(j.req.sel).toEqual({ layerId: 'cu5', refAbove: 'cu4', refBelow: 'cu6' });
    expect(j.req.line).toEqual({ type: 'se', W: 0.135, S: undefined, G: null, etch: false });
    expect(j.req.q).toBe(2);
    expect(j.req.conductor).toBe(true);
  });

  it('supersedes a stale job: rapid edits run once, and the in-flight job is cancelled', () => {
    mount();
    tick(DEBOUNCE_MS + 1);
    expect(runs.length).toBe(1);
    const w = screen.getByLabelText('Width W');
    fireEvent.change(w, { target: { value: '0.14' } });
    tick(50);
    fireEvent.change(w, { target: { value: '0.15' } });
    tick(DEBOUNCE_MS + 1);
    expect(runs.length).toBe(2);
    expect(runs[0].cancel).toHaveBeenCalled();
    const j = runs[1].job;
    expect(j.op === 'analyze' && j.req.line.W).toBe(0.15);
  });

  it('shows the result of the latest job', async () => {
    mount();
    tick(DEBOUNCE_MS + 1);
    const r = analyze({ ...((runs[0].job as Extract<Job, { op: 'analyze' }>).req), q: 1 });
    await act(async () => { runs[0].resolve(r); });
    expect(screen.getByText('Z0')).toBeInTheDocument();
    expect(screen.getAllByText('Asymmetric stripline').length).toBeGreaterThan(0);
  });

  it('button visibility follows the original page', () => {
    mount();
    expect(screen.getByRole('button', { name: 'Find W' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Find gap' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Round' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Differential' }));
    expect(screen.getByRole('button', { name: 'Find gap' })).toBeInTheDocument();
    expect(screen.getByLabelText('Target impedance')).toHaveValue('100');
    fireEvent.click(screen.getByLabelText(/Most compact/));
    expect(screen.queryByRole('button', { name: 'Find W' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Find gap' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Round' })).toBeNull();
    expect(screen.getByLabelText('Width W')).toBeDisabled();
  });

  it('compact mode sends a compact job and writing W back does not re-run it', async () => {
    mount();
    fireEvent.click(screen.getByLabelText(/Most compact/));
    tick(DEBOUNCE_MS + 1);
    const last = runs[runs.length - 1];
    expect(last.job.op).toBe('compact');
    if (last.job.op !== 'compact') return;
    expect(last.job.tol).toBeCloseTo(0.05, 12);
    const res = analyze({ ...last.job.req, line: { ...last.job.req.line, W: 0.125 }, q: 1 });
    const n = runs.length;
    await act(async () => { last.resolve({ ok: true, W: 0.125, z: 51.8, result: res, bound: 'wmin', message: 'Narrowest trace within +/-5 %: W 0.125 mm.' }); });
    tick(DEBOUNCE_MS + 1);
    expect(runs.length).toBe(n);
    expect(screen.getByLabelText('Width W')).toHaveValue('0.125');
    expect(screen.getByText(/Narrowest trace/)).toBeInTheDocument();
  });

  it('Find W writes W and reports a one-line message; a failure shows the message and a Why? detail', async () => {
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Find W' }));
    const j = runs[runs.length - 1];
    expect(j.job.op).toBe('findW');
    const res = analyze({ ...(j.job as Extract<Job, { op: 'findW' }>).req, line: { type: 'se', W: 0.1352, etch: false }, q: 1 });
    await act(async () => { j.resolve({ ok: true, W: 0.13519, z: 50, result: res }); });
    expect(screen.getByLabelText('Width W')).toHaveValue('0.1352');
    expect(screen.getByText(/W 0\.1352 mm for 50 Ω/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Find W' }));
    const k = runs[runs.length - 1];
    await act(async () => { k.resolve({ ok: false, reason: 'out-of-range', message: 'Out of reach', detail: 'Longer reason' }); });
    expect(screen.getByText('Out of reach')).toBeInTheDocument();
    expect(screen.getByText('Why?')).toBeInTheDocument();
    expect(screen.getByText('Longer reason')).toBeInTheDocument();
  });

  it('a debounce still pending when Find W is clicked does not cancel the search', async () => {
    mount();
    tick(DEBOUNCE_MS + 1);
    fireEvent.change(screen.getByLabelText('Width W'), { target: { value: '0.14' } });
    tick(50);
    fireEvent.click(screen.getByRole('button', { name: 'Find W' }));
    const j = runs[runs.length - 1];
    expect(j.job.op).toBe('findW');
    tick(DEBOUNCE_MS + 1);
    expect(j.cancel).not.toHaveBeenCalled();
    const res = analyze({ ...(j.job as Extract<Job, { op: 'findW' }>).req, line: { type: 'se', W: 0.1352, etch: false }, q: 1 });
    await act(async () => { j.resolve({ ok: true, W: 0.1352, z: 50, result: res }); });
    expect(screen.getByLabelText('Width W')).toHaveValue('0.1352');
  });

  it('a search that fails after superseding an in-flight analysis re-analyses the current inputs', async () => {
    mount();
    tick(DEBOUNCE_MS + 1);
    const first = runs[0];
    await act(async () => { first.resolve(analyze({ ...(first.job as Extract<Job, { op: 'analyze' }>).req, q: 1 })); });
    fireEvent.change(screen.getByLabelText('Width W'), { target: { value: '0.2' } });
    tick(DEBOUNCE_MS + 80); // the analyze for W 0.2 is now in flight
    const inflight = runs[runs.length - 1];
    expect(inflight.job.op === 'analyze' && inflight.job.req.line.W).toBe(0.2);
    fireEvent.click(screen.getByRole('button', { name: 'Find W' }));
    const search = runs[runs.length - 1];
    expect(search.job.op).toBe('findW');
    expect(inflight.cancel).toHaveBeenCalled();
    await act(async () => { search.resolve({ ok: false, reason: 'out-of-range', zRange: [20, 80], message: 'x' }); });
    const again = runs[runs.length - 1];
    expect(again.job.op).toBe('analyze');
    expect(again.job.op === 'analyze' && again.job.req.line.W).toBe(0.2);
  });

  it('a search that errors also re-analyses the current inputs', async () => {
    mount();
    tick(DEBOUNCE_MS + 1);
    fireEvent.change(screen.getByLabelText('Width W'), { target: { value: '0.2' } });
    tick(DEBOUNCE_MS + 80);
    fireEvent.click(screen.getByRole('button', { name: 'Find W' }));
    const search = runs[runs.length - 1];
    await act(async () => { search.reject(new Error('boom')); });
    const again = runs[runs.length - 1];
    expect(again.job.op === 'analyze' && again.job.req.line.W).toBe(0.2);
    expect(screen.getByText(/Calculation failed: boom/)).toBeInTheDocument();
  });

  it('a superseded reply that resolves late is ignored', async () => {
    opts.rejectOnCancel = false;
    mount();
    tick(DEBOUNCE_MS + 1);
    const first = runs[0];
    fireEvent.change(screen.getByLabelText('Width W'), { target: { value: '0.2' } }); // inputs change while it runs
    const diffRes = analyze({ stackup: (first.job as Extract<Job, { op: 'analyze' }>).req.stackup, sel: { layerId: 'cu5', refAbove: 'cu4', refBelow: 'cu6' }, line: { type: 'diff', W: 0.135, S: 0.2, etch: false }, q: 1 });
    await act(async () => { first.resolve(diffRes); });
    expect(screen.queryByText('Zdiff')).toBeNull();
  });

  it('a late search reply for superseded inputs does not write W', async () => {
    opts.rejectOnCancel = false;
    mount();
    tick(DEBOUNCE_MS + 1);
    fireEvent.click(screen.getByRole('button', { name: 'Find W' }));
    const search = runs[runs.length - 1];
    fireEvent.change(screen.getByLabelText('Width W'), { target: { value: '0.3' } });
    const res = analyze({ ...(search.job as Extract<Job, { op: 'findW' }>).req, q: 1 });
    await act(async () => { search.resolve({ ok: true, W: 0.1352, z: 50, result: res }); });
    expect(screen.getByLabelText('Width W')).toHaveValue('0.3');
  });

  it('a below-fab search keeps W, sends fmin and shows the reachable range in the display unit', async () => {
    mount();
    fireEvent.click(screen.getByRole('button', { name: 'Find W' }));
    const search = runs[runs.length - 1];
    expect(search.job.op === 'findW' && search.job.fmin).toBe(0.125);
    await act(async () => { search.resolve({ ok: false, reason: 'below-fab', zRange: [31.2, 48.4], message: 'raw ohm mm text' }); });
    expect(screen.getByLabelText('Width W')).toHaveValue('0.135');
    expect(screen.getByText(/needs W below the fab minimum 0\.125 mm; W ≥ 0\.125 mm gives 31\.2 to 48\.4 Ω/)).toBeInTheDocument();
  });

  it('L1 can be cleared back to none', () => {
    mount();
    const l1 = screen.getByLabelText('Length L1');
    fireEvent.change(l1, { target: { value: '25' } });
    expect(l1).toHaveValue('25');
    fireEvent.change(l1, { target: { value: '' } });
    expect(l1).toHaveValue('');
  });
});
