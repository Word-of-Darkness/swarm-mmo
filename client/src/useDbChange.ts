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
export function useDbChange(tables: DbTable[]) {
  const [, forceUpdate] = useState(0);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const onChange = () => {
      if (debounceRef.current) return;
      debounceRef.current = setTimeout(() => {
        debounceRef.current = null;
        forceUpdate((n) => n + 1);
      }, 200);
    };

    for (const table of tables) {
      table.onInsert(onChange);
      table.onUpdate?.(onChange);
      table.onDelete(onChange);
    }

    return () => {
      for (const table of tables) {
        table.removeOnInsert(onChange);
        table.removeOnUpdate?.(onChange);
        table.removeOnDelete(onChange);
      }
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, tables);
}
