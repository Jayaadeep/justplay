import { useCallback, useEffect, useState } from 'react';
import { api } from '@/api/apiClient';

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
