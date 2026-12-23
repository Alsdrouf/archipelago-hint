"use client";

import { useCallback, useEffect, useState } from "react";

import { callApi, errorMessage } from "@/lib/api";

export type ApiData<T> = {
  /** Stays while something newer loads. */
  data: T | null;
  /** Why the last request failed. */
  error: string | null;
  reload: () => void;
};

/** Loads something from the API, and again every so often if asked to. */
export function useApi<T>(
  /** Null to not load anything, and to keep what is there. */
  path: string | null,
  refreshMs?: number,
): ApiData<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Goes up to load it again. */
  const [version, setVersion] = useState<number>(0);
  const reload: () => void = useCallback(
    (): void => setVersion((current: number): number => current + 1),
    [],
  );

  useEffect((): (() => void) | undefined => {
    if (path === null) return undefined;
    const address: string = path;
    const controller: AbortController = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function load(): Promise<void> {
      try {
        const answer: unknown = await callApi("GET", address, {
          signal: controller.signal,
        });
        setData(answer as T);
        setError(null);
      } catch (failure: unknown) {
        if (controller.signal.aborted) return;
        setError(errorMessage(failure));
      }
      if (refreshMs !== undefined && !controller.signal.aborted) wait();
    }
    /** Doesn't ask for anything while nobody looks at the page. */
    function wait(): void {
      timer = setTimeout((): void => {
        if (document.hidden) wait();
        else void load();
      }, refreshMs);
    }

    void load();
    return (): void => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [path, refreshMs, version]);

  return { data, error, reload };
}
