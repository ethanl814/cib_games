import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type { Ack, HelloRequest } from '../../shared/types';

// ---- server clock, so every laptop shows the same countdown
// NTP-style: ping the server a few times, keep the sample with the shortest round trip, and assume
// the reply was sent halfway through it. Re-sync every 20 s. Until the first ping returns, views'
// serverNow gives a rough estimate.
let clockOffset = 0;
let bestRtt = Infinity;
let bestAt = 0;
export function serverNow(): number {
  return Date.now() + clockOffset;
}
export function clockQuality(): { offsetMs: number; rttMs: number } {
  return { offsetMs: Math.round(clockOffset), rttMs: Math.round(bestRtt) };
}
// read-only diagnostic (the latency checks read it from the page): window.cibClock()
if (typeof window !== 'undefined') (window as unknown as { cibClock: typeof clockQuality }).cibClock = clockQuality;
function roughSync(serverTime: number) {
  if (bestRtt !== Infinity) return;
  clockOffset = serverTime - Date.now();
}
async function pingSync(s: Socket, samples = 5) {
  // older samples go stale (laptops sleep, clocks drift): let a fresh round replace them
  if (Date.now() - bestAt > 60_000) bestRtt = Infinity;
  for (let i = 0; i < samples && s.connected; i++) {
    const t0 = Date.now();
    const serverTime = await new Promise<number | null>((resolve) => s.timeout(3000).emit('time', null, (err: unknown, t: number) => resolve(err ? null : t)));
    const t1 = Date.now();
    if (serverTime === null) continue;
    const rtt = t1 - t0;
    if (rtt <= bestRtt) {
      bestRtt = rtt;
      bestAt = t1;
      clockOffset = serverTime + rtt / 2 - t1;
    }
  }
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
      void pingSync(s);
    });
    const resync = setInterval(() => void pingSync(s, 3), 20_000);
    s.on('disconnect', () => setStatus('offline'));
    // after a redeploy the server's build changes: reload once to get the new page
    s.on('build', (id: string) => {
      const mine = document.querySelector<HTMLMetaElement>('meta[name="cib-build"]')?.content;
      if (mine && id && id !== 'dev' && mine !== id) window.location.reload();
    });
    s.io.on('reconnect_attempt', () => setStatus('connecting'));
    s.on('view', (v: V) => {
      roughSync(v.serverNow);
      setView(v);
    });
    return () => {
      clearInterval(resync);
      s.disconnect();
      socketRef.current = null;
    };
  }, [sendHello]);

  const emit = useCallback(<T = unknown,>(event: string, payload?: unknown): Promise<Ack<T>> => {
    return new Promise((resolve) => {
      const s = socketRef.current;
      if (!s || !s.connected) return resolve({ ok: false, error: 'You were offline for a moment, so that didn’t go through. Once the page says online, try again.' });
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
