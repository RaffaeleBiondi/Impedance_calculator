import { useEffect, useState } from 'react';

/**
 * Content width of an element in CSS px: 0 until measured, or where ResizeObserver is missing (jsdom).
 * Returns a callback ref, so an element mounted later (e.g. once data arrives) is measured too.
 */
export function useWidth<T extends HTMLElement>(): [(el: T | null) => void, number] {
  const [el, setEl] = useState<T | null>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    if (!el || typeof ResizeObserver !== 'function') return;
    const ro = new ResizeObserver(() => setW(Math.round(el.clientWidth)));
    ro.observe(el);
    setW(Math.round(el.clientWidth));
    return () => ro.disconnect();
  }, [el]);
  return [setEl, w];
}
