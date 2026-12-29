import { useEffect, useRef } from "react";

/**
 * Automatically clears a transient status/feedback notice after `delayMs`.
 */
export function useAutoDismissNotice<T>(
  value: T | null | undefined,
  clear: () => void,
  delayMs = 4500,
): void {
  const clearRef = useRef(clear);

  useEffect(() => {
    clearRef.current = clear;
  });

  useEffect(() => {
    if (!value) return;
    const timer = window.setTimeout(() => {
      clearRef.current();
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);
}
