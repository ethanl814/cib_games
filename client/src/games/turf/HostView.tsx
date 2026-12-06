import { useState } from 'react';
import type { Ack } from '../../../../shared/types';
import { Countdown } from '../../components/common';
import { cx, money, pnlClass } from '../../util';
import { type MapStore, SIZE_LABEL, type TurfHostView, TurfMapCanvas, colorOf, eventBadge, lastStores } from './common';

type HostCmd = (cmd: string, args?: unknown) => Promise<Ack>;

export function TurfHost({ g, cmd, connected }: { g: TurfHostView; cmd: HostCmd; connected: Record<string, boolean> }) {
  const [phase, setPhase] = useState('turn');
  const [secs, setSecs] = useState(String(g.settings.turnSeconds));
  const [show, setShow] = useState<'current' | 'last'>('current');
  const live = g.status !== 'finished';
  const placing = g.phase === 'place' && live;
  // the host may peek at this turn's secret choices
  const current: MapStore[] = g.current.flatMap((c, i) => (c.pos ? [{ index: i, name: c.name, store: { x: c.pos.x, y: c.pos.y, size: g.rules.sizes ? c.size : 'kiosk' } }] : []));
  const stores = placing && show === 'current' ? current : lastStores(g);
  const lastRows = g.lastTurn?.rows ?? [];
  return (
    <div className="stack">
      <div className="panel row">
        <div>
          <div className="muted small">Turn · phase</div>
          <div style={{ fontSize: '1.3rem', fontWeight: 700 }}>
            <span className="num">
              {g.turn}/{g.turns}
            </span>{' '}
            · {live ? g.phaseLabel : 'finished'}
            {g.turnWeight === 2 && live ? ' · ×2' : ''}
          </div>
        </div>
        {live && (
          <div>
            <div className="muted small">Ends in</div>
            <Countdown endsAt={g.phaseEndsAt} pausedMs={g.pausedRemainingMs} />
          </div>
        )}
        {placing && (
          <div>
            <div className="muted small">Placed · done</div>
            <div className="num" style={{ fontWeight: 700 }}>
              {g.placedCount} · {g.lockedCount} of {g.players.length}
            </div>
          </div>
        )}
        {placing && g.lockedCount < g.players.length && (
          <div className="small muted" style={{ maxWidth: 320 }}>
            Waiting for: {g.current.filter((c) => !c.locked).map((c) => c.name).slice(0, 6).join(', ')}
            {g.current.filter((c) => !c.locked).length > 6 ? ' …' : ''}. When they&apos;re done (or you press End this turn now), the turn ends.
          </div>
        )}
        <div style={{ flex: 1 }} />
        {live && (
          <>
            <button onClick={() => cmd('round.game', { cmd: 'advance' })} title="End this phase now">
              {placing ? 'End this turn now' : g.turn >= g.turns ? 'Finish now' : 'Next turn now'}
            </button>
            <span className="row" style={{ gap: 6 }}>
              <select
                value={phase}
                onChange={(e) => {
                  setPhase(e.target.value);
                  setSecs(String(e.target.value === 'first' ? g.settings.firstTurnSeconds : e.target.value === 'reveal' ? g.settings.revealSeconds : g.settings.turnSeconds));
                }}
              >
                <option value="first">first turn</option>
                <option value="turn">later turns</option>
                <option value="reveal">results</option>
              </select>
              <input type="number" value={secs} min={3} max={600} style={{ width: 70 }} onChange={(e) => setSecs(e.target.value)} />
              <button onClick={() => cmd('round.game', { cmd: 'setSeconds', args: { phase, seconds: Number(secs) } })}>Set seconds</button>
            </span>
          </>
        )}
      </div>

      {g.event && live && <div className="banner turf-event">Turn {g.turn} event: {g.event.text}</div>}

      <div className="turf-layout">
        <div className="panel turf-map-panel">
          {placing && (
            <div className="row" style={{ marginBottom: 6, gap: 6 }}>
              <button className={cx('small', show === 'current' && 'chosen')} onClick={() => setShow('current')}>
                This turn so far (secret)
              </button>
              <button className={cx('small', show === 'last' && 'chosen')} onClick={() => setShow('last')}>
                Last turn (what players see)
              </button>
            </div>
          )}
          <TurfMapCanvas map={g.map} stores={stores} tint="all" names eventSpot={g.event ? { spot: g.event.spot, badge: eventBadge(g.event) } : null} />
        </div>
        <div className="panel turf-side">
          <h3>Players</h3>
          <table className="small turf-table">
            <thead>
              <tr>
                <th>Player</th>
                <th>This turn</th>
                <th className="r">Last turn</th>
                <th className="r">Total</th>
              </tr>
            </thead>
            <tbody>
              {g.current.map((c, i) => {
                const lr = lastRows.find((r) => r.id === c.id);
                return (
                  <tr key={c.id}>
                    <td>
                      <span className={cx('dot', connected[c.id] ? 'on' : 'off')} />
                      <span className="turf-swatch" style={{ background: colorOf(i) }} />
                      {c.name}
                    </td>
                    <td className="small">
                      {c.pos ? `(${c.pos.x}, ${c.pos.y})` : <span className="warn">not placed</span>}
                      {g.rules.sizes && c.pos ? ` ${SIZE_LABEL[c.size]}` : ''}
                      {c.locked ? ' ✓' : ''}
                    </td>
                    <td className={cx('r num', pnlClass(lr?.profit))}>{lr ? money(lr.profit) : '–'}</td>
                    <td className={cx('r num', pnlClass(c.total))}>{money(c.total)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="muted small">✓ = pressed “I’m done”. When everyone has, the turn ends early.</p>
        </div>
      </div>
    </div>
  );
}
