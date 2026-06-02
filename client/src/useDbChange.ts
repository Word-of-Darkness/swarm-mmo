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
 * Debounces rapid changes into a single re-render (200ms).
 */
export function useDbChange(tables: DbTable[]): number {
  const [version, forceUpdate] = useState(0);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Keep the initial tables in a ref so the subscription effect can run once on
  // mount. Callers pass a fresh array literal every render (and `conn.db.*`
  // accessors may return fresh handles), so depending on `tables` directly
  // would tear down and re-register every listener on every render. The set of
  // tables for a given component is stable, so capturing the initial value is
  // sufficient.
  const tablesRef = useRef(tables);

  useEffect(() => {
    const onChange = () => {
      if (debounceRef.current) return;
      debounceRef.current = setTimeout(() => {
        debounceRef.current = null;
        forceUpdate((n) => n + 1);
      }, 200);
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
