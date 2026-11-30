import { useEffect } from 'react';

/** Clears transient status text after a few seconds (e.g. “C003 marked complete.”). */
export function useAutoClear(value, setValue, ms = 4500) {
  useEffect(() => {
    if (!value) return undefined;
    const timer = window.setTimeout(() => setValue(''), ms);
    return () => window.clearTimeout(timer);
  }, [value, ms, setValue]);
}