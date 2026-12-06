import { useEffect, useRef, useState } from 'react';
import type { PlayerPayload } from '../../../shared/types';
import { ConnDot, ConnectionBanner } from '../components/common';
import { BriefingBody, BriefingHeader } from '../components/Briefing';
import { Sidebar, useSidebar } from '../components/Sidebar';
import { GAME_UI } from '../games/registry';
import { useConnection } from '../net';
import { cx, money, pnlClass } from '../util';

const TOKEN_KEY = 'cib_token';
const NAME_KEY = 'cib_name';

export function PlayerApp() {
  const tokenRef = useRef<string | null>(localStorage.getItem(TOKEN_KEY));
  const conn = useConnection<PlayerPayload>(() => ({ role: 'player', token: tokenRef.current ?? undefined }));
  const v = conn.view;

  const expired = conn.helloResult && !conn.helloResult.ok && tokenRef.current !== null && conn.helloResult.error?.includes('expired');

  // If the server restarted and the host restores the game from a backup, our saved token becomes
  // valid again: keep quietly retrying so players pop back in without doing anything.
  const waitingForRestore = !!(v && !v.me && tokenRef.current);
  useEffect(() => {
    if (!waitingForRestore) return;
    const t = setInterval(conn.sendHello, 3000);
    return () => clearInterval(t);
  }, [waitingForRestore, conn.sendHello]);

  async function logout() {
    if (!window.confirm('Switch player on this laptop? You can rejoin any time with your name and PIN.')) return;
    await conn.emit('logout');
    localStorage.removeItem(TOKEN_KEY);
    tokenRef.current = null;
  }

  const ui = v?.round ? GAME_UI[v.round.gameId] : undefined;
  const side = useSidebar(v);
  const live = !!(v?.round && (v.round.status === 'running' || v.round.status === 'paused'));
  const briefing = v?.round?.status === 'briefing';
  const practiceLive = !!(v?.inRound && v.round?.practice && live);

  // the host's latest announcement, shown once at the top until dismissed (or 2 minutes old)
  const [dismissed, setDismissed] = useState(0);
  const announce = v?.chat?.room.filter((m) => m.announce).at(-1);
  const showAnnounce = announce && announce.id > dismissed && Date.now() - announce.at < 120_000;

  return (
    <>
      <div className="topbar">
        <div className="brand">
          CIB <span>Games</span>
        </div>
        <div className="spacer" />
        {v?.me && (
          <>
            <button className={cx('small', side.tab === 'rules' && 'active')} onClick={() => side.setTab(side.tab === 'rules' ? null : 'rules')}>
              Rules
            </button>
            <button className={cx('small', side.tab === 'chat' && 'active')} onClick={() => side.setTab(side.tab === 'chat' ? null : 'chat')}>
              Chat{side.totalUnread > 0 && <span className="count">{side.totalUnread}</span>}
            </button>
            <span className="who">
              <b>{v.me.name}</b>{' '}
              <button className="small ghost" onClick={logout}>
                Switch
              </button>
            </span>
          </>
        )}
        <ConnDot status={conn.status} />
      </div>
      <ConnectionBanner status={conn.status} />
      {v?.me && side.tab && <Sidebar v={v} emit={conn.emit} tab={side.tab} setTab={side.setTab} unread={side.unread} mark={side.mark} />}
      <div className={cx('page', v?.me && side.tab && 'with-sidebar')}>
        {showAnnounce && (
          <div className="banner info">
            <span style={{ flex: 1 }}>
              <b>Host:</b> {announce!.text}
            </span>
            <button className="small" onClick={() => setDismissed(announce!.id)}>
              OK
            </button>
          </div>
        )}
        {practiceLive && !briefing && <div className="practice-strip">Practice round: play it for real, nothing counts.</div>}
        {!v ? (
          <p className="muted">Connecting…</p>
        ) : !v.me ? (
          <JoinForm
            notice={expired ? 'The server restarted. Hang on a moment while the host restores the game (this page reconnects by itself), or rejoin with your same name and PIN.' : null}
            onJoin={async (name, pin) => {
              const res = await conn.emit<{ token: string }>('join', { name, pin });
              if (res.ok && res.data) {
                localStorage.setItem(TOKEN_KEY, res.data.token);
                localStorage.setItem(NAME_KEY, name);
                tokenRef.current = res.data.token;
              }
              return res.ok ? null : res.error ?? 'Could not join.';
            }}
          />
        ) : v.inRound && v.game && ui && v.round && v.round.status === 'briefing' ? (
          <PlayerBriefing v={v} onReady={() => conn.emit('ready')} />
        ) : v.inRound && v.game && ui && v.round ? (
          <>
            <ui.Player g={v.game} emit={conn.emit} roundId={v.round.id} label={v.round.label} practice={v.round.practice} />
            {v.round.status === 'finished' && (
              <div style={{ marginTop: 14 }}>
                <MyRounds v={v} />
              </div>
            )}
          </>
        ) : (
          <Lobby v={v} />
        )}
      </div>
    </>
  );
}

function JoinForm({ onJoin, notice }: { onJoin: (name: string, pin: string) => Promise<string | null>; notice: string | null }) {
  const [name, setName] = useState(localStorage.getItem(NAME_KEY) ?? '');
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="join panel">
      <h1>Join the game</h1>
      <p className="muted">Use the same name and PIN all night. If your laptop dies, log in again from any device with them.</p>
      {notice && <div className="banner info">{notice}</div>}
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(await onJoin(name, pin));
          setBusy(false);
        }}
      >
        <label>
          <div className="muted small">Name (as you want it on the leaderboard)</div>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={24} autoFocus placeholder="e.g. Alex K" />
        </label>
        <label>
          <div className="muted small">4-digit PIN (pick one and remember it)</div>
          <input className="pin" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))} inputMode="numeric" placeholder="••••" />
        </label>
        <div className="error">{error}</div>
        <button className="primary" disabled={busy || name.trim().length < 2 || pin.length !== 4}>
          {busy ? 'Joining…' : 'Join'}
        </button>
      </form>
    </div>
  );
}

function Lobby({ v }: { v: PlayerPayload }) {
  const live = v.round && (v.round.status === 'briefing' || v.round.status === 'running' || v.round.status === 'paused');
  return (
    <div className="stack" style={{ maxWidth: 900, margin: '0 auto' }}>
      <div className="panel">
        <h1>You&apos;re in, {v.me?.name}.</h1>
        {v.me?.sittingOut ? (
          <p className="warn">The host has you sitting out for now.</p>
        ) : live ? (
          <p>A round of {v.round!.gameName} is running without you. You&apos;ll be in the next one: keep this tab open.</p>
        ) : v.round?.status === 'aborted' ? (
          <p className="muted">The last round was cancelled. Waiting for the host…</p>
        ) : (
          <p className="muted">Waiting for the host to start the next round. Keep this tab open; it updates by itself.</p>
        )}
      </div>
      <MyRounds v={v} />
    </div>
  );
}

function MyRounds({ v }: { v: PlayerPayload }) {
  return (
    <div className="panel my-rounds">
      <h2>Your rounds</h2>
      {v.myRounds.length === 0 ? (
        <p className="muted">Your result in each round shows up here when it ends.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Round</th>
              <th className="r">Your rank</th>
              <th className="r">Your P&amp;L</th>
            </tr>
          </thead>
          <tbody>
            {v.myRounds
              .slice()
              .reverse()
              .map((r) => (
                <tr key={r.roundId}>
                  <td>
                    {r.gameName}: {r.label} {r.practice && <span className="pill practice">practice</span>}
                  </td>
                  <td className="r num">
                    {r.rank} / {r.of}
                  </td>
                  <td className={cx('r num', pnlClass(r.pnl))}>{money(r.pnl)}</td>
                </tr>
              ))}
          </tbody>
        </table>
      )}
      <p className="muted small" style={{ marginBottom: 0 }}>
        The overall ranking stays secret until the host reveals it at the end of the night.
      </p>
    </div>
  );
}

/** The round's rules, before its clock starts. */
function PlayerBriefing({ v, onReady }: { v: PlayerPayload; onReady: () => void }) {
  const ui = GAME_UI[v.round!.gameId];
  const doc = ui.briefing(v.game, { mode: 'player', meName: v.me?.name });
  return (
    <div className="briefing">
      <BriefingHeader gameName={v.round!.gameName} label={v.round!.label} practice={v.round!.practice} lede={doc.lede} />
      <BriefingBody doc={doc} mode="player" />
      <div className="briefing-actions">
        {v.ready ? (
          <p className="ready-note">You&apos;re ready. The host starts the round for everyone; this page switches by itself.</p>
        ) : (
          <>
            <button className="primary big-btn" onClick={onReady}>
              I&apos;ve read it
            </button>
            <span className="muted small">The round starts when the host says go. You can reopen these rules any time with Rules at the top.</span>
          </>
        )}
      </div>
    </div>
  );
}
