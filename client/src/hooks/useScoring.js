import { useCallback, useEffect, useRef, useState } from 'react';
import { openDB } from 'idb';
import { activeInnings, prepareUndo, projectOperation } from '@just-play/cricket';
import { api, createUuid, errorText } from '@/api/apiClient';
import { sendScore } from '@/api/scoringApi';
import { notifyError } from '@/stores/uiStore';

let dbPromise;
function queueDb() {
  dbPromise ||= openDB('just-play-scoring', 1, {
    upgrade(db) {
      if (!db.objectStoreNames.contains('queues')) db.createObjectStore('queues');
    },
  });
  return dbPromise;
}

async function readQueue(matchId) {
  try {
    return (await (await queueDb()).get('queues', matchId)) || [];
  } catch {
    return [];
  }
}

async function saveQueue(matchId, items) {
  try {
    const db = await queueDb();
    if (items.length) await db.put('queues', items, matchId);
    else await db.delete('queues', matchId);
  } catch {
    // IndexedDB may be unavailable in private browsing; memory queue still functions.
  }
}

export default function useScoring(matchId) {
  const path = '/matches/' + matchId;
  const [state, setState] = useState({
    match: null,
    data: null,
    error: null,
    pending: 0,
    conflict: null,
  });
  const current = useRef(null);
  const confirmedRef = useRef(null);
  const pending = useRef([]);
  const inFlight = useRef(false);
  const retryCount = useRef(0);
  const retryTimer = useRef(null);
  const alive = useRef(false);

  const projectPending = useCallback(
    (confirmed, queue) =>
      queue.reduce((base, item) => {
        const optimistic = projectOperation(base.game, base.history, item);
        return { ...base, game: optimistic.game, history: [...base.history, optimistic.entry] };
      }, confirmed),
    [],
  );

  const sync = useCallback(async () => {
    if (inFlight.current || !pending.current.length || !navigator.onLine) return;
    if (retryTimer.current) {
      clearTimeout(retryTimer.current);
      retryTimer.current = null;
    }
    inFlight.current = true;
    while (pending.current.length && navigator.onLine) {
      try {
        const operation = pending.current[0];
        const ack = await sendScore(path, operation);
        pending.current.shift();
        retryCount.current = 0;
        await saveQueue(matchId, pending.current);

        let base = confirmedRef.current;
        if (ack.game && ack.history) {
          base = ack;
        } else if (ack.duplicate) {
          const alreadyKnown = base?.history?.some((e) => e.id === operation.clientEventId);
          base = alreadyKnown
            ? { ...base, revision: Math.max(base.revision ?? 0, ack.revision ?? 0) }
            : await api(path + '/score');
        } else if (base && ack.entry && ack.revision === (base.revision ?? 0) + 1) {
          try {
            const next = projectOperation(base.game, base.history, {
              clientEventId: ack.entry.id,
              inningsNumber: ack.entry.inningsNumber,
              action: ack.entry.action,
            });
            base = {
              ...base,
              game: next.game,
              history: [...base.history, next.entry],
              revision: ack.revision,
            };
          } catch {
            base = await api(path + '/score');
          }
        } else {
          base = await api(path + '/score');
        }
        confirmedRef.current = base;

        let data = base;
        try {
          data = projectPending(base, pending.current);
        } catch (err) {
          current.current = base;
          if (alive.current)
            setState((old) => ({
              ...old,
              data: base,
              pending: pending.current.length,
              conflict: { message: errorText(err) },
            }));
          break;
        }
        current.current = data;
        if (alive.current)
          setState((old) => ({ ...old, data, pending: pending.current.length, conflict: null }));
      } catch (error) {
        const status = error.response?.status;
        const transient =
          !error.response || error.code === 'ECONNABORTED' || status >= 500 || status === 429;
        if (transient) {
          const delay = Math.min(30000, 1000 * 2 ** retryCount.current);
          retryCount.current = Math.min(retryCount.current + 1, 6);
          if (alive.current && navigator.onLine) {
            retryTimer.current = setTimeout(() => {
              retryTimer.current = null;
              void sync();
            }, delay);
          }
          break;
        }
        if (alive.current) setState((old) => ({ ...old, conflict: { message: errorText(error) } }));
        break;
      }
    }
    inFlight.current = false;
  }, [matchId, path, projectPending]);

  const refresh = useCallback(async () => {
    try {
      const [match, serverData, stored] = await Promise.all([
        api(path),
        api(path + '/score'),
        readQueue(matchId),
      ]);
      if (!pending.current.length && stored.length) {
        const known = new Set(serverData.history.map((entry) => entry.id));
        pending.current = stored.filter((item) => !known.has(item.clientEventId));
        await saveQueue(matchId, pending.current);
      }
      confirmedRef.current = serverData;
      let data = serverData;
      let conflict = null;
      if (pending.current.length) {
        try {
          data = projectPending(serverData, pending.current);
        } catch (err) {
          conflict = { message: errorText(err) };
        }
      }
      if (alive.current) {
        current.current = data;
        setState({ match, data, pending: pending.current.length, error: null, conflict });
      }
      if (pending.current.length && !conflict) void sync();
    } catch (error) {
      if (alive.current) setState((old) => ({ ...old, error }));
    }
  }, [matchId, path, projectPending, sync]);

  useEffect(() => {
    alive.current = true;
    refresh();
    const onOnline = () => {
      retryCount.current = 0;
      void sync();
    };
    window.addEventListener('online', onOnline);
    return () => {
      alive.current = false;
      if (retryTimer.current) clearTimeout(retryTimer.current);
      window.removeEventListener('online', onOnline);
    };
  }, [refresh, sync]);

  function act(action) {
    if (!current.current) return null;
    const { game, history } = current.current;
    try {
      if (action.type === 'undo')
        action = { ...action, targetId: prepareUndo(history, game).targetId };
      const operation = {
        clientEventId: createUuid(),
        inningsNumber: activeInnings(game)?.number || 0,
        action,
      };
      const projected = projectOperation(game, history, operation);
      current.current = {
        ...current.current,
        game: projected.game,
        history: [...history, projected.entry],
      };
      pending.current.push(operation);
      void saveQueue(matchId, pending.current);
      setState((old) => ({ ...old, data: current.current, pending: pending.current.length }));
      void sync();
      return projected;
    } catch (error) {
      notifyError(error);
      return null;
    }
  }

  function retry() {
    setState((old) => ({ ...old, conflict: null }));
    void sync();
  }

  async function discard() {
    pending.current.shift();
    await saveQueue(matchId, pending.current);
    await refresh();
  }

  const syncStatus = state.conflict
    ? 'Sync paused'
    : !navigator.onLine
      ? state.pending
        ? 'Saved offline'
        : 'Offline'
      : state.pending
        ? 'Syncing'
        : 'Synced';
  return { ...state, act, refresh, retry, discard, syncStatus };
}
