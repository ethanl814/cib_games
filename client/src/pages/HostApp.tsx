import { useEffect, useRef, useState } from 'react';
import type { HostPayload, HostRoundInfo } from '../../../shared/types';
import { ConnDot, ConnectionBanner, StandingsTable, standingsCsv } from '../components/common';
import { LineupEditor, SettingsForm } from '../components/host';
import { RunOfShow } from '../components/RunOfShow';
import { BriefingBody } from '../components/Briefing';
import { GAME_UI } from '../games/registry';
import { useConnection } from '../net';
import { cx, downloadText, money } from '../util';

const KEY_STORE = 'cib_host_key';
const BACKUP_STORE = 'cib_backup';

interface LocalBackup {
  savedAt: number;
  eventId: string;
  players: number;
  rounds: number;
  snapshot: unknown;
}

function readBackup(): LocalBackup | null {
  try {
    return JSON.parse(localStorage.getItem(BACKUP_STORE) ?? 'null');
  } catch {
    return null;
  }
}

// Accept ?key=... once, then strip it from the address bar so it never shows on a shared screen.
function initialKey(): string {
  const url = new URL(window.location.href);
  const k = url.searchParams.get('key');
  if (k) {
    localStorage.setItem(KEY_STORE, k);
    url.searchParams.delete('key');
    window.history.replaceState(null, '', url.pathname + url.search);
    return k;
  }
  return localStorage.getItem(KEY_STORE) ?? '';
}

export function HostApp() {
  const keyRef = useRef(initialKey());
  const conn = useConnection<HostPayload>(() => (keyRef.current ? { role: 'host', key: keyRef.current } : null));
  const [keyInput, setKeyInput] = useState('');
  const [toast, setToast] = useState<string | null>(null);
  const [backup, setBackup] = useState<LocalBackup | null>(readBackup());
  /** Host chose to keep the server's (different) event, so the old backup may be overwritten. */
  const adoptRef = useRef(false);
  const [adopted, setAdopted] = useState(false);
  const v = conn.view;
  const authed = !!v && conn.helloResult?.ok !== false;

  async function cmd(c: string, args?: unknown) {
    const res = await conn.emit('host', { cmd: c, args });
    if (!res.ok) setToast(res.error ?? 'Command failed');
    return res;
  }

  // Back the whole event up into this browser every 10 s. Free hosting wipes the server's disk on
  // restart; this copy lets the host put everything back with one click.
  useEffect(() => {
    if (!authed || conn.status !== 'online') return;
    const save = async () => {
      const res = await conn.emit<any>('host', { cmd: 'state.export' });
      const snap = res.data;
      if (!res.ok || !snap || (snap.players.length === 0 && snap.rounds.length === 0)) return;
      // Never overwrite the backup of a different event (e.g. the server restarted empty and a
      // player has already rejoined) until the host decides what to do with it.
      const existing = readBackup();
      if (existing && existing.eventId !== snap.eventId && !adoptRef.current) return;
      const b: LocalBackup = { savedAt: Date.now(), eventId: snap.eventId, players: snap.players.length, rounds: snap.rounds.length, snapshot: snap };
      try {
        localStorage.setItem(BACKUP_STORE, JSON.stringify(b));
        setBackup(b);
      } catch {
        /* storage full: ignore */
      }
    };
    void save();
    const t = setInterval(save, 10_000);
    return () => clearInterval(t);
  }, [authed, conn.status, conn.emit]);

  // Keep a sleeping free-tier server awake while the dashboard is open.
  useEffect(() => {
    const t = setInterval(() => void fetch('/healthz').catch(() => {}), 4 * 60_000);
    return () => clearInterval(t);
  }, []);

  // A restarted free-tier server comes back empty. If that's what happened (not a deliberate reset),
  // put the event back from this browser's backup straight away; players' pages reconnect by themselves.
  const autoRestored = useRef<string | null>(null);
  useEffect(() => {
    if (!v || !backup || adoptRef.current) return;
    if (v.isEmpty && v.emptyReason === 'boot' && backup.players > 0 && backup.eventId !== v.eventId && autoRestored.current !== v.eventId) {
      autoRestored.current = v.eventId;
      void cmd('state.import', {
        snapshot: backup.snapshot,
        reason: `The server restarted. The event was restored automatically from this browser's backup (${new Date(backup.savedAt).toLocaleTimeString()}).`,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v?.eventId, v?.isEmpty, v?.emptyReason, backup]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  if (!keyRef.current || conn.helloResult?.ok === false) {
    return (
      <div className="page">
        <div className="join panel">
          <h1>Host login</h1>
          {conn.helloResult?.ok === false && keyRef.current && <div className="banner bad">{conn.helloResult.error}</div>}
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              keyRef.current = keyInput.trim();
              localStorage.setItem(KEY_STORE, keyRef.current);
              conn.sendHello();
            }}
          >
            <input type="password" value={keyInput} onChange={(e) => setKeyInput(e.target.value)} placeholder="Host key" autoFocus />
            <button className="primary">Enter</button>
          </form>
        </div>
      </div>
    );
  }
  if (!v) return <div className="page muted">Connecting…</div>;

  const connected = Object.fromEntries(v.players.map((p) => [p.id, p.connected]));
  const live = v.current && (v.current.status === 'briefing' || v.current.status === 'running' || v.current.status === 'paused') ? v.current : null;
  const showRestore = !!backup && backup.players > 0 && backup.eventId !== v.eventId && !adopted;

  return (
    <>
      <div className="topbar">
        <div className="brand">
          CIB <span>Games</span> · Host
        </div>
        <a href="/" target="_blank" rel="noreferrer">
          Player page ↗
        </a>
        <a href="/screen" target="_blank" rel="noreferrer">
          Projector ↗
        </a>
        <span className="row" style={{ gap: 4 }}>
          <span className="muted small">Projector shows:</span>
          {(['auto', 'lobby'] as const).map((m) => (
            <button key={m} className={cx('small', v.screenMode === m && 'active')} onClick={() => cmd('screen.mode', { mode: m })} title={m === 'auto' ? 'The current round, or the last round’s results' : 'The join address and who’s connected'}>
              {m === 'auto' ? 'Game' : 'Join screen'}
            </button>
          ))}
        </span>
        <div className="spacer" />
        {backup && <span className="muted small">backed up {new Date(backup.savedAt).toLocaleTimeString()}</span>}
        <ConnDot status={conn.status} />
      </div>
      <ConnectionBanner status={conn.status} />
      <div className="page">
        {toast && <div className="banner bad">{toast}</div>}
        {v.notice && (
          <div className="banner">
            <span style={{ flex: 1 }}>{v.notice}</span>
            <button className="small" onClick={() => cmd('notice.dismiss')}>
              OK
            </button>
          </div>
        )}
        {showRestore && (
          <div className="banner info">
            <span style={{ flex: 1 }}>
              <b>The server is running a different event from this browser&apos;s backup</b> (it probably restarted). Backup from{' '}
              <b>{new Date(backup!.savedAt).toLocaleTimeString()}</b>: {backup!.players} players, {backup!.rounds} rounds. Server now: {v.players.length} players, {v.rounds.length} rounds.
            </span>
            <button className="primary" onClick={() => cmd('state.import', { snapshot: backup!.snapshot })}>
              Restore backup
            </button>
            <button
              className="small"
              onClick={() => {
                if (!window.confirm('Keep the server\u2019s current event? The old backup in this browser will be replaced.')) return;
                adoptRef.current = true;
                setAdopted(true);
              }}
            >
              Keep server&apos;s event
            </button>
          </div>
        )}

        <div className="host-layout">
          <PlayersPanel v={v} cmd={cmd} emit={conn.emit} onError={setToast} />
          <div className="stack">
            <RunOfShow v={v} cmd={cmd} />
            {live ? <LiveRound v={v} r={live} cmd={cmd} connected={connected} /> : <NewRound v={v} cmd={cmd} />}
            {!live && v.current?.status === 'finished' && v.game != null && GAME_UI[v.current.gameId] && (
              <details className="panel">
                <summary>Last round in detail: {v.current.gameName}: {v.current.label}</summary>
                <div style={{ marginTop: 10 }}>{(() => {
                  const UI = GAME_UI[v.current!.gameId].Host;
                  return <UI g={v.game} cmd={cmd} connected={connected} />;
                })()}</div>
              </details>
            )}
            <div className="panel">
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <h2 style={{ margin: 0 }}>
                  Standings <span className="pill">private: only on this page</span>
                </h2>
                <button className="small" onClick={() => downloadText('cib-standings.csv', standingsCsv(v.standings), 'text/csv')}>
                  Download CSV
                </button>
              </div>
              <p className="muted small">
                Each game converts total P&amp;L to rank points (100 first, 0 last); totals add the games up. Raw P&amp;L in brackets. Players and the projector never receive this table: players only see their own result in each round. Don&apos;t share this screen until the reveal.
              </p>
              <StandingsTable standings={v.standings} />
              {v.standings.games.length > 0 && (
                <div className="row small" style={{ marginTop: 8 }}>
                  <span className="muted">Game weights:</span>
                  {v.standings.games.map((g) => (
                    <label key={g.gameId} className="row" style={{ gap: 4 }}>
                      {g.name}
                      <input
                        type="number"
                        step={0.25}
                        min={0}
                        max={10}
                        defaultValue={g.weight}
                        style={{ width: 70 }}
                        onBlur={(e) => {
                          if (Number(e.target.value) !== g.weight) void cmd('weights.set', { gameId: g.gameId, weight: Number(e.target.value) });
                        }}
                      />
                    </label>
                  ))}
                </div>
              )}
            </div>
            <HostChat v={v} cmd={cmd} />
            <History v={v} cmd={cmd} />
            <BackupPanel
              v={v}
              cmd={cmd}
              onReset={() => {
                localStorage.removeItem(BACKUP_STORE);
                setBackup(null);
              }}
            />
          </div>
        </div>
      </div>
    </>
  );
}

type Cmd = (c: string, args?: unknown) => Promise<{ ok: boolean; error?: string; data?: unknown }>;

function PlayersPanel({ v, cmd, emit, onError }: { v: HostPayload; cmd: Cmd; emit: (e: string, p?: unknown) => Promise<{ ok: boolean; error?: string }>; onError: (e: string) => void }) {
  const online = v.players.filter((p) => p.connected).length;
  const players = v.players.slice().sort((a, b) => Number(a.bot) - Number(b.bot) || a.name.localeCompare(b.name, undefined, { numeric: true }));
  const botCount = v.players.filter((p) => p.bot).length;
  const [botN, setBotN] = useState('5');
  const [busy, setBusy] = useState(false);
  return (
    <div className="panel">
      <h2>
        Players <span className="muted small">{online} online / {v.players.length}</span>
      </h2>
      <p className="muted small" style={{ marginTop: 0 }}>
        Players go to <b>{window.location.host}</b> and join with a name + PIN.
      </p>
      <div className="bots-row">
        <span className="small muted">Practice bots</span>
        <select value={botN} onChange={(e) => setBotN(e.target.value)} aria-label="How many bots">
          {[1, 3, 5, 8, 11, 14].map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
        <button
          className="small"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            const res = await emit('bots', { cmd: 'add', n: Number(botN) });
            setBusy(false);
            if (!res.ok) onError(res.error ?? 'Could not add bots.');
          }}
        >
          {busy ? 'Adding…' : 'Add'}
        </button>
        {botCount > 0 && (
          <button
            className="small"
            onClick={async () => {
              const res = await emit('bots', { cmd: 'remove' });
              if (!res.ok) onError(res.error ?? 'Could not remove bots.');
            }}
          >
            Remove {botCount}
          </button>
        )}
      </div>
      <div className="players-list">
        {players.length === 0 && <div className="muted small">Nobody has joined yet.</div>}
        {players.map((p) => (
          <div key={p.id} className={cx('p', p.sittingOut && 'out')}>
            <span className={cx('dot', p.connected ? 'on' : 'off')} title={p.connected ? 'online' : 'offline'} />
            <span className="name" title={p.name}>
              {p.name}
              {p.bot && <span className="tag">bot</span>}
            </span>
            <button className="small" title={p.sittingOut ? 'Include in the next round' : 'Leave out of the next round'} onClick={() => cmd('player.sitOut', { playerId: p.id, value: !p.sittingOut })}>
              {p.sittingOut ? 'in' : 'out'}
            </button>
            <details style={{ position: 'relative' }}>
              <summary className="small">⋯</summary>
              <div className="panel" style={{ position: 'absolute', right: 0, zIndex: 5, width: 160 }}>
                <button
                  className="small"
                  onClick={() => {
                    const pin = window.prompt(`New 4-digit PIN for ${p.name}:`);
                    if (pin) void cmd('player.resetPin', { playerId: p.id, pin });
                  }}
                >
                  Reset PIN
                </button>{' '}
                <button
                  className="small"
                  onClick={() => {
                    const name = window.prompt('New name:', p.name);
                    if (name) void cmd('player.rename', { playerId: p.id, name });
                  }}
                >
                  Rename
                </button>{' '}
                <button
                  className="small danger"
                  onClick={() => {
                    if (window.confirm(`Remove ${p.name}? Their results drop out of the standings.`)) void cmd('player.remove', { playerId: p.id });
                  }}
                >
                  Remove
                </button>
              </div>
            </details>
          </div>
        ))}
      </div>
    </div>
  );
}

function NewRound({ v, cmd }: { v: HostPayload; cmd: Cmd }) {
  const d = v.draft;
  if (!d) {
    return (
      <div className="panel">
        <h2>Start a round</h2>
        <div className="stack">
          {v.games.map((g) => (
            <div key={g.id} className="panel" style={{ background: 'var(--panel-2)', opacity: g.available ? 1 : 0.5 }}>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <div>
                  <b>{g.name}</b> {!g.available && <span className="pill">coming soon</span>}
                  <div className="muted small">{g.tagline}</div>
                </div>
              </div>
              {g.available && (
                <div className="row" style={{ marginTop: 8 }}>
                  {g.presets.map((p) => (
                    <button key={p.id} className={p.practice ? undefined : 'primary'} title={p.description} onClick={() => cmd('draft.new', { gameId: g.id, presetId: p.id })}>
                      {p.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    );
  }
  const game = v.games.find((g) => g.id === d.gameId)!;
  const preset = game.presets.find((p) => p.id === d.presetId);
  return (
    <div className="panel stack">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h2 style={{ margin: 0 }}>Next round: {game.name}</h2>
        <div className="row">
          <button onClick={() => cmd('draft.cancel')}>Cancel</button>
          <button className="primary" style={{ fontSize: '1.05rem' }} onClick={() => cmd('round.start')}>
            Start round
          </button>
        </div>
      </div>
      <div className="row">
        <label className="row" style={{ gap: 6 }}>
          Preset
          <select value={d.presetId} onChange={(e) => cmd('draft.update', { presetId: e.target.value })}>
            {game.presets.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className="row" style={{ gap: 6 }}>
          Label
          <input defaultValue={d.label} key={d.presetId + d.label} onBlur={(e) => e.target.value !== d.label && cmd('draft.update', { label: e.target.value })} style={{ width: 220 }} />
        </label>
        <label className="row" style={{ gap: 6 }}>
          <input type="checkbox" checked={d.practice} onChange={(e) => cmd('draft.update', { practice: e.target.checked })} />
          Practice (doesn&apos;t count)
        </label>
      </div>
      {preset && <div className="muted small">{preset.description}</div>}
      <LineupEditor
        lineup={d.lineup}
        players={v.players}
        label={game.lineupLabel}
        onMove={(pid, group) => cmd('draft.move', { playerId: pid, group })}
        onReshuffle={() => cmd('draft.reshuffle')}
        onAddMissing={() => cmd('draft.addMissing')}
      />
      <details>
        <summary>All settings ({game.settingsSchema.length})</summary>
        <div style={{ marginTop: 8 }}>
          <SettingsForm schema={game.settingsSchema} values={d.settings} onChange={(patch) => cmd('draft.update', { settings: patch })} />
        </div>
      </details>
    </div>
  );
}

function LiveRound({ v, r, cmd, connected }: { v: HostPayload; r: HostRoundInfo; cmd: Cmd; connected: Record<string, boolean> }) {
  const UI = GAME_UI[r.gameId]?.Host;
  if (r.status === 'briefing') return <BriefingControls v={v} r={r} cmd={cmd} />;
  return (
    <div className="stack">
      <div className="panel row">
        <h2 style={{ margin: 0 }}>
          {r.gameName}: {r.label}
        </h2>
        <span className={cx('pill', r.status === 'running' ? 'live' : 'paused')}>{r.status}</span>
        {r.practice && <span className="pill practice">practice</span>}
        <div style={{ flex: 1 }} />
        {r.status === 'running' ? (
          <button onClick={() => cmd('round.pause')}>Pause</button>
        ) : (
          <button className="primary" onClick={() => cmd('round.resume')}>
            Resume
          </button>
        )}
        <button
          onClick={() => {
            if (window.confirm('End the round now? Completed periods count; the current one is discarded.')) void cmd('round.finish');
          }}
        >
          End round
        </button>
        <button
          className="danger"
          onClick={() => {
            if (window.confirm('Abort and throw away this round? Nobody gets a score for it.')) void cmd('round.abort');
          }}
        >
          Abort
        </button>
      </div>
      {UI && v.game != null && <UI g={v.game} cmd={cmd} connected={connected} />}
    </div>
  );
}

function History({ v, cmd }: { v: HostPayload; cmd: Cmd }) {
  if (v.rounds.length === 0) return null;
  const names = Object.fromEntries(v.players.map((p) => [p.id, p.name]));
  return (
    <div className="panel">
      <h2>Rounds played</h2>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Round</th>
              <th>Status</th>
              <th className="r">Players</th>
              <th>Top 3</th>
              <th>Counts?</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {v.rounds
              .slice()
              .reverse()
              .map((r) => {
                const top = r.results
                  ? Object.entries(r.results)
                      .sort((a, b) => b[1].score - a[1].score)
                      .slice(0, 3)
                      .map(([pid, res]) => `${names[pid] ?? '?'} ${money(res.pnl)}`)
                      .join(', ')
                  : '';
                return (
                  <tr key={r.id}>
                    <td>
                      {r.gameName}: {r.label}
                      <div className="muted small">{new Date(r.startedAt).toLocaleTimeString()}</div>
                    </td>
                    <td>
                      <span className={cx('pill', r.status === 'running' && 'live', r.status === 'paused' && 'paused')}>{r.status}</span>
                    </td>
                    <td className="r num">{r.participants.length}</td>
                    <td className="small">{top}</td>
                    <td>
                      <label className="row small" style={{ gap: 4 }}>
                        <input type="checkbox" checked={!r.practice} onChange={(e) => cmd('round.setPractice', { roundId: r.id, practice: !e.target.checked })} />
                        scored
                      </label>
                    </td>
                    <td>
                      {r.status !== 'running' && r.status !== 'paused' && r.status !== 'briefing' && (
                        <button
                          className="small"
                          onClick={() => {
                            if (window.confirm('Delete this round from the record?')) void cmd('round.delete', { roundId: r.id });
                          }}
                        >
                          delete
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function BackupPanel({ v, cmd, onReset }: { v: HostPayload; cmd: Cmd; onReset: () => void }) {
  return (
    <details className="panel">
      <summary>Backup &amp; reset</summary>
      <div className="stack" style={{ marginTop: 10 }}>
        <p className="muted small" style={{ margin: 0 }}>
          This browser keeps an automatic backup (every 10 s). If the server restarts and comes back empty, a banner offers to restore it. You can also save a file.
        </p>
        <div className="row">
          <button
            onClick={async () => {
              const res = await cmd('state.export');
              if (res.ok) downloadText(`cib-backup-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`, JSON.stringify(res.data));
            }}
          >
            Download backup file
          </button>
          <label className="btn">
            Restore from file…
            <input
              type="file"
              accept="application/json"
              style={{ display: 'none' }}
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                try {
                  const snapshot = JSON.parse(await f.text());
                  if (window.confirm('Replace everything on the server with this backup?')) await cmd('state.import', { snapshot });
                } catch {
                  window.alert('That file is not a valid backup.');
                }
                e.target.value = '';
              }}
            />
          </label>
          <button
            className="danger"
            onClick={async () => {
              const typed = window.prompt('This deletes all players, rounds and standings (e.g. after a rehearsal). Type RESET to confirm.');
              if (typed === 'RESET') {
                const res = await cmd('event.reset', { confirm: 'RESET' });
                if (res.ok) onReset();
              }
            }}
          >
            Reset event…
          </button>
        </div>
        <div className="muted small">Event id {v.eventId}</div>
      </div>
    </details>
  );
}

function HostChat({ v, cmd }: { v: HostPayload; cmd: Cmd }) {
  const [text, setText] = useState('');
  const c = v.chat;
  const total = c.room.length + c.dms.reduce((a, d) => a + d.messages.length, 0);
  const time = (at: number) => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return (
    <details className="panel">
      <summary>
        <b>Chat</b> <span className="muted small">{total} messages · {c.dms.length} private conversations</span>
      </summary>
      <div className="stack" style={{ marginTop: 10 }}>
        <div className="row">
          <label className="row" style={{ gap: 6 }}>
            <input type="checkbox" checked={c.settings.enabled} onChange={(e) => cmd('chat.settings', { enabled: e.target.checked })} />
            Chat on
          </label>
          <label className="row" style={{ gap: 6 }}>
            <input type="checkbox" checked={c.settings.dms} onChange={(e) => cmd('chat.settings', { dms: e.target.checked })} />
            Private messages on
          </label>
        </div>
        <form
          className="row"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!text.trim()) return;
            const res = await cmd('chat.announce', { text });
            if (res.ok) setText('');
          }}
        >
          <input value={text} onChange={(e) => setText(e.target.value)} maxLength={300} placeholder="Announcement to every player" style={{ flex: 1 }} />
          <button>Announce</button>
        </form>
        <div className="grid2">
          <div>
            <h3>Everyone</h3>
            <div className="chat-log">
              {c.room.length === 0 && <div className="muted small">Nothing yet.</div>}
              {c.room
                .slice()
                .reverse()
                .map((m) => (
                  <div key={m.id} className={cx('small', m.announce && 'warn')}>
                    <span className="muted">{time(m.at)}</span> <b>{m.fromName}</b> {m.text}
                  </div>
                ))}
            </div>
          </div>
          <div>
            <h3>Private</h3>
            <div className="chat-log">
              {c.dms.length === 0 && <div className="muted small">No private conversations.</div>}
              {c.dms.map((d) => (
                <details key={`${d.a}|${d.b}`}>
                  <summary className="small">
                    {d.a} and {d.b} <span className="muted">({d.messages.length})</span>
                  </summary>
                  {d.messages.map((m) => (
                    <div key={m.id} className="small">
                      <span className="muted">{time(m.at)}</span> <b>{m.fromName}</b> {m.text}
                    </div>
                  ))}
                </details>
              ))}
            </div>
          </div>
        </div>
      </div>
    </details>
  );
}

/** While players read the rules: who's ready, the rules they're reading, and Begin play. */
function BriefingControls({ v, r, cmd }: { v: HostPayload; r: HostRoundInfo; cmd: Cmd }) {
  const names = Object.fromEntries(v.players.map((p) => [p.id, p]));
  const humans = r.participants.filter((id) => !names[id]?.bot);
  const readyHumans = humans.filter((id) => r.ready.includes(id));
  const waiting = humans.filter((id) => !r.ready.includes(id)).map((id) => names[id]?.name ?? '?');
  return (
    <div className="stack">
      <div className="panel briefing-host">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <div>
            <div className="muted small">
              {r.gameName}: {r.label}
              {r.practice ? ' · practice' : ''}
            </div>
            <h2 style={{ margin: '4px 0' }}>Players are reading the rules</h2>
            <div>
              <b className="num">{readyHumans.length}</b> of {humans.length} players ready{waiting.length > 0 && waiting.length <= 8 && <span className="muted"> · waiting for {waiting.join(', ')}</span>}
            </div>
          </div>
          <div className="row">
            <button
              className="danger"
              onClick={() => {
                if (window.confirm('Cancel this round? Nothing counts and you can set it up again.')) void cmd('round.abort');
              }}
            >
              Cancel
            </button>
            <button className="primary big-btn" onClick={() => cmd('round.begin')}>
              Begin play
            </button>
          </div>
        </div>
        <p className="muted small" style={{ marginBottom: 0 }}>
          The projector shows the same rules. Walk the room through them, then press Begin play: the clock starts for everyone at once. You don&apos;t have to wait for everyone to press ready.
        </p>
      </div>
      {v.game != null && GAME_UI[r.gameId] && (
        <details className="panel" open>
          <summary>What players are reading</summary>
          <div style={{ marginTop: 10 }}>
            <BriefingBody doc={GAME_UI[r.gameId].briefing(hostBriefingView(v.game, r.gameId), { mode: 'host' })} mode="host" />
          </div>
        </details>
      )}
    </div>
  );
}

/** The host's game view has the same rules fields the briefing needs, under slightly different names. */
function hostBriefingView(g: any, gameId: string): any {
  if (gameId === 'cartel') return { ...g, rules: { ...g.settings }, groups: (g.groups ?? []).map((x: any) => ({ members: x.members })), totalPeriods: g.settings?.showPeriodCount ? g.totalPeriods : null };
  if (gameId === 'throw' || gameId === 'peg') return { ...g, rules: { ...g.settings } };
  return g;
}
