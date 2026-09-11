import { useEffect, useRef, useState } from "react";

interface DbTable {
  onInsert(cb: () => void): void;
  onUpdate?(cb: () => void): void;
  onDelete(cb: () => void): void;
  removeOnInsert(cb: () => void): void;
  removeOnUpdate?(cb: () => void): void;
  removeOnDelete(cb: () => void): void;
}

/**
 * Re-render when any of the given DB tables change.
 * Debounces rapid changes into a single re-render (`intervalMs`, default 200ms).
 */
export function useDbChange(tables: DbTable[], intervalMs = 200): number {
  const [version, forceUpdate] = useState(0);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Keep the initial tables in a ref so the subscription effect can run once on
  // mount. Callers pass a fresh array literal every render (and `conn.db.*`
  // accessors may return fresh handles), so depending on `tables` directly
  // would tear down and re-register every listener on every render. The set of
  // tables for a given component is stable, so capturing the initial value is
  // sufficient.
  const tablesRef = useRef(tables);
  // Same reasoning as `tablesRef`: read once at mount, not on every render, so a caller
  // that (like `tables`) passes a stable constant never tears down its listeners.
  const intervalRef = useRef(intervalMs);

  useEffect(() => {
    const onChange = () => {
      if (debounceRef.current) return;
      debounceRef.current = setTimeout(() => {
        debounceRef.current = null;
        forceUpdate((n) => n + 1);
      }, intervalRef.current);
    };

    const subscribed = tablesRef.current;
    for (const table of subscribed) {
      table.onInsert(onChange);
      table.onUpdate?.(onChange);
      table.onDelete(onChange);
    }

    return () => {
      for (const table of subscribed) {
        table.removeOnInsert(onChange);
        table.removeOnUpdate?.(onChange);
        table.removeOnDelete(onChange);
      }
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  return version;
}
