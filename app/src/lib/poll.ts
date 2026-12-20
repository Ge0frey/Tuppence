import { useCallback, useEffect, useRef, useState } from "react";

export interface Polled<T> {
  data: T | null;
  error: unknown;
  /** Consecutive failed refreshes since the last success. */
  failures: number;
  loading: boolean;
  refresh: () => void;
}

/** Re-reads `load` every `ms` while the page is visible; keeps the last good value. */
export function usePolling<T>(load: () => Promise<T>, ms: number, deps: unknown[]): Polled<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [failures, setFailures] = useState(0);
  const [loading, setLoading] = useState(true);
  const loadRef = useRef(load);
  loadRef.current = load;
  const seq = useRef(0);

  const run = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const v = await loadRef.current();
      if (mine !== seq.current) return;
      setData(v);
      setError(null);
      setFailures(0);
    } catch (e) {
      if (mine !== seq.current) return;
      setError(e);
      setFailures((f) => f + 1);
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    setData(null);
    setLoading(true);
    setFailures(0);
    run();
    const t = setInterval(() => {
      if (document.visibilityState === "visible") run();
    }, ms);
    return () => {
      clearInterval(t);
      seq.current++;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return { data, error, failures, loading, refresh: run };
}
