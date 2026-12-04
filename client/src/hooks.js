import { useCallback, useEffect, useState } from 'react';
import { api } from './api';

export function useOnline() {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  return online;
}

export function useResource(path, initialValue = null) {
  const [resource, set] = useState({ data: initialValue, pending: Boolean(path), error: null });
  const [revision, setRevision] = useState(0);
  const reload = useCallback(() => setRevision((value) => value + 1), []);
  useEffect(() => {
    if (!path) return;
    const request = new AbortController();
    set((state) => ({ ...state, pending: true, error: null }));
    api(path, { signal: request.signal }).then(
      (data) => set({ data, pending: false, error: null }),
      (error) => {
        if (!request.signal.aborted) set((state) => ({ ...state, pending: false, error }));
      },
    );
    return () => request.abort();
  }, [path, revision]);
  const setData = useCallback(
    (data) =>
      set((state) => ({
        ...state,
        data: typeof data === 'function' ? data(state.data) : data,
      })),
    [],
  );
  return { ...resource, reload, setData };
}

export function useDebounce(value, delay = 250) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

export function haptic(pattern = 8) {
  navigator.vibrate?.(pattern);
}
