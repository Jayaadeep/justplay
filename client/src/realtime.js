import { io } from 'socket.io-client';
import { useEffect, useRef, useState } from 'react';

export function liveSocket() {
  return io(import.meta.env.VITE_SOCKET_ORIGIN || undefined, {
    withCredentials: true,
    timeout: 5500,
    transports: ['websocket', 'polling'],
  });
}

export function useMatchStream(matchId, token, onUpdate, onFallback) {
  const [connected, setConnected] = useState(false);
  const [disconnected, setDisconnected] = useState(false);
  const latest = useRef({ onUpdate, onFallback });
  latest.current = { onUpdate, onFallback };
  useEffect(() => {
    if (!matchId) return;
    const socket = liveSocket();
    const fail = () => {
      setConnected(false);
      setDisconnected(true);
    };
    socket.on('connect', () => {
      socket.timeout(5000).emit('match:join', { matchId, token }, (error, response) => {
        const joined = !error && response?.success;
        setConnected(Boolean(joined));
        setDisconnected(!joined);
        if (joined) latest.current.onFallback();
      });
    });
    socket.on('match:update', (patch) => {
      if (patch.matchId === matchId) latest.current.onUpdate(patch);
    });
    socket.on('disconnect', fail);
    socket.on('connect_error', fail);
    return () => {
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
