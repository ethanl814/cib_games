import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type { Ack, HelloRequest } from '../../shared/types';

// ---- server clock: views carry serverNow so countdowns agree across laptops
let clockOffset = 0;
export function serverNow(): number {
  return Date.now() + clockOffset;
}
function syncClock(serverTime: number) {
  const fresh = serverTime - Date.now();
  // ignore tiny jitter, follow real jumps
  clockOffset = Math.abs(fresh - clockOffset) > 250 ? fresh : clockOffset * 0.8 + fresh * 0.2;
}

export type ConnStatus = 'connecting' | 'online' | 'offline';

/**
 * One Socket.IO connection per page. Re-identifies (hello) on every connect and reconnect, so a
 * dropped laptop or a server restart heals itself. Uses Socket.IO's default transports (long-polling
 * first, then upgrade to WebSocket), which works on the widest range of networks.
 */
export function useConnection<V extends { serverNow: number }>(getHello: () => HelloRequest | null) {
  const [status, setStatus] = useState<ConnStatus>('connecting');
  const [view, setView] = useState<V | null>(null);
  const [helloResult, setHelloResult] = useState<Ack<any> | null>(null);
  const socketRef = useRef<Socket | null>(null);
  const helloRef = useRef(getHello);
  helloRef.current = getHello;

  const sendHello = useCallback(() => {
    const s = socketRef.current;
    const h = helloRef.current();
    if (!s || !h) return;
    s.timeout(8000).emit('hello', h, (err: unknown, res: Ack) => {
      setHelloResult(err ? { ok: false, error: 'No response from server.' } : res);
    });
  }, []);

  useEffect(() => {
    const s = io({ reconnectionDelay: 500, reconnectionDelayMax: 3000 });
    socketRef.current = s;
    s.on('connect', () => {
      setStatus('online');
      sendHello();
    });
    s.on('disconnect', () => setStatus('offline'));
    s.io.on('reconnect_attempt', () => setStatus('connecting'));
    s.on('view', (v: V) => {
      syncClock(v.serverNow);
      setView(v);
    });
    return () => {
      s.disconnect();
      socketRef.current = null;
    };
  }, [sendHello]);

  const emit = useCallback(<T = unknown,>(event: string, payload?: unknown): Promise<Ack<T>> => {
    return new Promise((resolve) => {
      const s = socketRef.current;
      if (!s || !s.connected) return resolve({ ok: false, error: 'Not connected. Reconnecting…' });
      s.timeout(8000).emit(event, payload, (err: unknown, res: Ack<T>) => {
        resolve(err ? { ok: false, error: 'No response from server. Check your connection.' } : res);
      });
    });
  }, []);

  return { status, view, emit, helloResult, sendHello };
}

/** Re-render on an interval (for countdowns). */
export function useNow(intervalMs = 250): number {
  const [now, setNow] = useState(serverNow());
  useEffect(() => {
    const t = setInterval(() => setNow(serverNow()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}
