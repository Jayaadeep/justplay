import { io } from 'socket.io-client';
import { useEffect, useRef, useState } from 'react';
import { api } from '@/api/apiClient';
import { useAuth } from '@/stores/authStore';

let refreshInFlight = null;

export function refreshSocketAuth() {
  if (!useAuth.getState().user) return Promise.resolve(false);
  if (!refreshInFlight) {
    refreshInFlight = api('/auth/refresh', { method: 'POST' })
      .then(() => true)
      .catch(() => false)
      .finally(() => {
        refreshInFlight = null;
      });
  }
  return refreshInFlight;
}

export function liveSocket() {
  return io(import.meta.env.VITE_SOCKET_ORIGIN || undefined, {
    withCredentials: true,
    timeout: 5500,
    transports: ['websocket', 'polling'],
  });
}

export function mergeMatchPatch(baseState, patch) {
  if (!patch) return baseState;
  if (patch.state) return patch.state;
  if (!patch.summary) return baseState;
  const summary = patch.summary;
  const prevInnings = baseState?.innings || [];
  const nextInnings = (summary.innings || []).map((inn, idx) => {
    const existing = prevInnings[idx];
    if (!existing) return inn;
    const mergedBatting = inn.batting
      ? { ...(existing.batting || {}), ...inn.batting }
      : existing.batting;
    const mergedBowling = inn.bowling
      ? { ...(existing.bowling || {}), ...inn.bowling }
      : existing.bowling;
    let mergedDeliveries = existing.deliveries;
    if (Array.isArray(inn.deliveries)) {
      if (
        patch.delivery &&
        existing.deliveries?.length &&
        patch.actionType !== 'edit' &&
        patch.actionType !== 'undo'
      ) {
        const seen = new Set(existing.deliveries.map((d) => d.id));
        mergedDeliveries = seen.has(patch.delivery.id)
          ? existing.deliveries
          : [...existing.deliveries, patch.delivery];
      } else {
        mergedDeliveries =
          existing.deliveries?.length > inn.deliveries.length &&
          !['edit', 'undo'].includes(patch.actionType)
            ? existing.deliveries
            : inn.deliveries;
      }
    }
    return {
      ...existing,
      ...inn,
      ...(mergedBatting ? { batting: mergedBatting } : {}),
      ...(mergedBowling ? { bowling: mergedBowling } : {}),
      ...(mergedDeliveries ? { deliveries: mergedDeliveries } : {}),
    };
  });
  return {
    ...(baseState || {}),
    ...summary,
    innings: nextInnings,
  };
}

export function useMatchStream(matchId, token, onUpdate, onFallback) {
  const [connected, setConnected] = useState(false);
  const [disconnected, setDisconnected] = useState(false);
  const latest = useRef({ onUpdate, onFallback });
  latest.current = { onUpdate, onFallback };
  useEffect(() => {
    if (!matchId) return;
    let active = true;
    const socket = liveSocket();
    const fail = () => {
      setConnected(false);
      setDisconnected(true);
    };
    const handleAuthDrop = () => {
      fail();
      refreshSocketAuth().then((ok) => {
        if (ok && active && !socket.connected) socket.connect();
      });
    };
    socket.on('connect', () => {
      socket.timeout(5000).emit('match:join', { matchId, token }, (error, response) => {
        const joined = !error && response?.success;
        setConnected(Boolean(joined));
        setDisconnected(!joined);
        if (joined) {
          if (response.state) {
            latest.current.onUpdate({
              matchId,
              revision: response.revision ?? 0,
              state: response.state,
            });
          } else {
            latest.current.onFallback();
          }
        }
      });
    });
    socket.on('match:update', (patch) => {
      if (patch.matchId === matchId) {
        latest.current.onUpdate(patch);
        if (['edit', 'undo'].includes(patch.actionType)) latest.current.onFallback();
      }
    });
    socket.on('auth:expired', handleAuthDrop);
    socket.on('disconnect', (reason) => {
      fail();
      if (reason === 'io server disconnect' && useAuth.getState().user) handleAuthDrop();
    });
    socket.on('connect_error', fail);
    return () => {
      active = false;
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, [matchId, token]);
  useEffect(() => {
    if (!matchId || connected) return;
    const interval = setInterval(() => latest.current.onFallback(), 10000);
    return () => clearInterval(interval);
  }, [connected, matchId]);
  return { connected, disconnected };
}
