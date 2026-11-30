import { useCallback, useEffect, useRef, useState } from 'react';
import { kvGet, kvPut } from './server';

/**
 * State persisted in the server's key-value table. Changes are saved (debounced) only after the
 * stored value has been loaded, so an early default never overwrites real data.
 */
export function useServerState<T>(key: string, initial: T): [T, (update: T | ((prev: T) => T)) => void, boolean] {
  const [value, setValue] = useState<T>(initial);
  const [loaded, setLoaded] = useState(false);
  const dirty = useRef(false);

  useEffect(() => {
    let alive = true;
    kvGet<T>(key)
      .then((v) => {
        if (!alive) return;
        if (v !== null && v !== undefined) setValue(v);
        setLoaded(true);
      })
      .catch(() => alive && setLoaded(true));
    return () => {
      alive = false;
    };
  }, [key]);

  useEffect(() => {
    if (!loaded || !dirty.current) return;
    const id = setTimeout(() => void kvPut(key, value).catch(() => undefined), 300);
    return () => clearTimeout(id);
  }, [key, value, loaded]);

  const set = useCallback((update: T | ((prev: T) => T)) => {
    dirty.current = true;
    setValue(update);
  }, []);

  return [value, set, loaded];
}
