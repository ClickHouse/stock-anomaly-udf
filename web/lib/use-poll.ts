"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type FetcherState<T> = {
  data: T;
  loading: boolean;
  error: string | null;
};

export function usePoll<T>(
  fetcher: () => Promise<T>,
  intervalMs: number,
  initial: T,
): FetcherState<T> & { refresh: () => void } {
  const [state, setState] = useState<FetcherState<T>>({
    data: initial,
    loading: false,
    error: null,
  });

  const fetcherRef = useRef(fetcher);
  useEffect(() => {
    fetcherRef.current = fetcher;
  }, [fetcher]);

  const refresh = useCallback(async () => {
    setState((s) => ({ ...s, loading: true }));
    try {
      const data = await fetcherRef.current();
      setState({ data, loading: false, error: null });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setState((s) => ({ ...s, loading: false, error: msg }));
    }
  }, []);

  useEffect(() => {
    const id = window.setInterval(refresh, intervalMs);
    return () => window.clearInterval(id);
  }, [refresh, intervalMs]);

  return { ...state, refresh };
}
