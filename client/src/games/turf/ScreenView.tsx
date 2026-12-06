import { Countdown } from '../../components/common';
import { cx, money, pnlClass } from '../../util';
import { type TurfScreenView, TurfMapCanvas, colorOf, eventBadge, lastStores } from './common';

export function TurfScreen({ g, label, practice }: { g: TurfScreenView; label: string; practice: boolean }) {
  const finished = g.status === 'finished';
  const placing = g.phase === 'place' && !finished;
  const stores = lastStores(g);
  const last = g.lastTurn;
  return (
    <>
      <div className="row" style={{ alignItems: 'flex-end' }}>
        <div>
          <div className="title">Turf</div>
          <div className="muted">
            {label}
            {practice && !/practice/i.test(label) ? ' · practice' : ''}
          </div>
        </div>
        <div style={{ flex: 1 }} />
        {!finished ? (
          <>
            <div style={{ textAlign: 'right', marginRight: 40 }}>
              <div className="muted">Turn</div>
              <div className="num big-clock">
                {g.turn}
                <span className="muted" style={{ fontSize: '0.5em' }}>
                  /{g.turns}
                </span>
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div className="muted">{g.status === 'paused' ? 'Paused' : placing ? `${g.placedCount} of ${g.players.length} placed · ${g.lockedCount} done` : `Turn ${g.turn} results`}</div>
              <Countdown endsAt={g.phaseEndsAt} pausedMs={g.pausedRemainingMs} className="big-clock" />
            </div>
          </>
        ) : (
          <div className="title">Final</div>
        )}
      </div>

      {g.event && placing && <div className="banner turf-event big">This turn: {g.event.text}</div>}
      {g.turnWeight === 2 && placing && <div className="banner turf-event big">Last turn: customers count double.</div>}

      <div className="turf-screen">
        <div className="turf-screen-map">
          <TurfMapCanvas map={g.map} stores={stores} tint={placing ? 'none' : 'all'} names big maxHeight={Math.max(360, window.innerHeight - (g.event || g.turnWeight === 2 ? 300 : 240))} eventSpot={g.event ? { spot: g.event.spot, badge: eventBadge(g.event) } : null} />
          <div className="muted turf-legend">
            Brighter = more customers. Every customer goes to the nearest store.{' '}
            {placing ? (stores.length ? 'Showing where everyone was at the end of last turn. New spots stay secret until the timer ends.' : 'Stores appear when the timer ends.') : ''}
          </div>
        </div>
        <div className="stack">
          {finished && g.leaderboard ? (
            <div className="panel">
              <h2>Round results</h2>
              <table className="turf-table">
                <tbody>
                  {g.leaderboard.slice(0, 12).map((r) => (
                    <tr key={r.id}>
                      <td className="num">{r.rank}</td>
                      <td>
                        <span className="turf-swatch" style={{ background: colorOf(g.players.findIndex((p) => p.id === r.id)) }} />
                        {r.name}
                      </td>
                      <td className={cx('r num', pnlClass(r.total))}>{money(r.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : last ? (
            <div className="panel">
              <h2>Turn {last.turn}: biggest stores</h2>
              {last.event && <div className="muted">{last.event}</div>}
              <table className="turf-table">
                <tbody>
                  {[...last.rows].sort((a, b) => b.customers - a.customers).slice(0, 6).map((r, i) => (
                    <tr key={r.id}>
                      <td className="num">{i + 1}</td>
                      <td>
                        <span className="turf-swatch" style={{ background: colorOf(g.players.findIndex((p) => p.id === r.id)) }} />
                        {r.name}
                      </td>
                      <td className="r num">{Math.round(r.customers).toLocaleString('en-US')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="muted small">Customers won that turn.</div>
            </div>
          ) : (
            <div className="panel">
              <h2>How it works</h2>
              <ol className="turf-how">
                <li>Everyone picks a square for their store, in secret.</li>
                <li>When the timer ends, all stores appear at once.</li>
                <li>Every customer walks to the nearest store. $1 each.</li>
                <li>Next turn, move or stay{g.rules.moveFee > 0 ? ` (moving costs ${money(g.rules.moveFee)})` : ''}.</li>
              </ol>
              <p className="muted">The busiest neighbourhood is only worth it if not everyone goes there.</p>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
