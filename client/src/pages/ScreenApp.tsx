import { type ReactNode, useLayoutEffect, useRef } from 'react';
import type { ScreenPayload } from '../../../shared/types';
import { BriefingBody, BriefingHeader } from '../components/Briefing';
import { ConnectionBanner } from '../components/common';
import { GAME_UI } from '../games/registry';
import { useConnection } from '../net';
import { cx } from '../util';

/** The projector view. Shows only public information: never the overall standings (host only). */
export function ScreenApp() {
  const conn = useConnection<ScreenPayload>(() => ({ role: 'screen' }));
  const v = conn.view;
  if (!v) return <div className="screen muted">Connecting…</div>;

  const ui = v.round ? GAME_UI[v.round.gameId] : undefined;
  const showRound = v.mode === 'auto' && v.round && v.round.status !== 'aborted' && v.game && ui;

  return (
    <div className="screen">
      <ConnectionBanner status={conn.status} />
      {showRound && v.round!.status === 'briefing' ? (
        <FitToScreen>
          <div className="screen-briefing">
            <BriefingHeader gameName={v.round!.gameName} label={v.round!.label} practice={v.round!.practice} lede={ui.briefing(v.game, { mode: 'screen' }).lede} big />
            <BriefingBody doc={ui.briefing(v.game, { mode: 'screen' })} mode="screen" />
            <div className="muted">Read the rules on your screen, then press “I’ve read it”. The host starts the round when everyone’s ready.</div>
          </div>
        </FitToScreen>
      ) : showRound ? (
        <ui.Screen g={v.game} label={v.round!.label} practice={v.round!.practice} />
      ) : (
        <Lobby v={v} />
      )}
    </div>
  );
}

/** Shrinks its content (never below 55%) so it fits the projector without scrolling. */
function FitToScreen({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      el.style.zoom = '1';
      const avail = window.innerHeight - el.getBoundingClientRect().top - 16;
      el.style.zoom = String(Math.max(0.55, Math.min(1, avail / el.scrollHeight)));
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  });
  return <div ref={ref}>{children}</div>;
}

function Lobby({ v }: { v: ScreenPayload }) {
  const online = v.players.filter((p) => p.connected).length;
  return (
    <>
      <div className="title">
        CIB <span>Games</span>
      </div>
      <div>
        <div className="muted">Open this on your laptop:</div>
        <div className="join-url">{window.location.host}</div>
        <div className="muted">Pick a name and a 4-digit PIN. Keep the PIN; it&apos;s your login all night.</div>
      </div>
      <div className="muted">
        {v.players.length} joined · {online} online
      </div>
      <div className="player-cloud screen-fill">
        {v.players.map((p) => (
          <span key={p.name} className="pc">
            <span className={cx('dot', p.connected ? 'on' : 'off')} />
            {p.name}
          </span>
        ))}
      </div>
    </>
  );
}
