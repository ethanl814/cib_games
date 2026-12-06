import { Countdown } from '../../components/common';
import { cx, money, pnlClass } from '../../util';
import { ProbBar, SeatDice, type ThrowScreenView, ownText, seatName } from './common';

export function ThrowScreen({ g, label, practice }: { g: ThrowScreenView; label: string; practice: boolean }) {
  const finished = g.status === 'finished';
  // up to 3 tables: one per row with big cards; 4+: two columns
  const cols = g.tables.length > 3 ? 2 : 1;
  const cardSize = cols === 1 ? 'lg' : 'md';
  const dup = g.rules.dealMode === 'duplicate';
  return (
    <>
      <div className="row" style={{ alignItems: 'flex-end' }}>
        <div>
          <div className="title">
            <span>Throw</span>
          </div>
          <div className="muted">
            {label}
            {practice && !/practice/i.test(label) ? ' · practice' : ''}
          </div>
        </div>
        <div style={{ flex: 1 }} />
        {!finished ? (
          <>
            <div style={{ textAlign: 'right', marginRight: 40 }}>
              <div className="muted">
                Hand {g.hand}/{g.hands}
              </div>
              <div className={cx('throw-screen-phase', g.phase === 'decide' && 'warn')}>{g.status === 'paused' ? 'Paused' : g.phaseLabel}</div>
            </div>
            <Countdown endsAt={g.phaseEndsAt} pausedMs={g.pausedRemainingMs} className="big-clock" />
          </>
        ) : (
          <div className="title">Round over</div>
        )}
      </div>

      {finished && g.leaderboard ? (
        <div className="screen-fill" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 24 }}>
          <div className="panel" style={{ overflow: 'hidden' }}>
            <h3>{dup ? 'Round results (score = P&L vs. players with the same cards)' : 'Round results'}</h3>
            <table>
              <thead>
                <tr>
                  <th>#</th>
                  <th>Player</th>
                  <th className="r">P&amp;L</th>
                  {dup && <th className="r">Score</th>}
                </tr>
              </thead>
              <tbody>
                {g.leaderboard.slice(0, 16).map((r, i) => (
                  <tr key={r.id}>
                    <td className="num muted">{i + 1}</td>
                    <td>
                      {r.name} <span className="muted small">(Table {r.table})</span>
                    </td>
                    <td className={cx('r num', pnlClass(r.pnl))}>{money(r.pnl)}</td>
                    {dup && <td className={cx('r num', pnlClass(r.score))}>{money(r.score)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="stack">
            {g.tables.map((t) => (t.result ? <ScreenReveal key={t.label} t={t} /> : null))}
          </div>
        </div>
      ) : (
        <div className="screen-fill" style={{ display: 'grid', gridTemplateColumns: '1fr 300px', gap: 20 }}>
          <div className={cx('throw-screen-tables', cols === 1 && 'wide')} style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
            {g.tables.map((t) => (
              <div key={t.label} className="panel throw-screen-table">
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <b className="throw-table-label">Table {t.label}</b>
                  <span className="muted small num">
                    Σ bids {t.sumBids ?? '–'} · Σ asks {t.sumAsks ?? '–'}
                  </span>
                </div>
                <div className="throw-screen-seats" style={{ gridTemplateColumns: `repeat(${t.seats.length}, minmax(0, 1fr))` }}>
                  {t.seats.map((s) => {
                    const win = t.result?.winners.includes(s.index);
                    const thrown = t.result?.suspectedThrow[s.index];
                    return (
                      <div key={s.index} className={cx('throw-screen-seat', win && 'winner', thrown && 'thrown')}>
                        <div className="small throw-seat-head">
                          <b>{seatName(s.index)}</b>
                          {thrown && <span className="throw-badge">THROWN?</span>}
                        </div>
                        <div className="small muted throw-owner">{s.ownerName ?? 'House'}</div>
                        <SeatDice hidden={s.hidden} secretCount={g.rules.secretDice} up={s.up} drawn={s.drawn} size={cardSize} />
                        <div className="small">
                          {s.total !== null ? (
                            <b>
                              {s.total}
                              {s.busted ? ' bust' : ''}
                            </b>
                          ) : (
                            <span className="muted">
                              face-up {s.showing} + 2 secret
                              {s.active ? '' : ' · stopped'}
                            </span>
                          )}
                        </div>
                        <ProbBar value={s.implied} win={win} />
                        <div className="num small">
                          <span className="pos">bid {s.bestBid ?? '–'}</span> · <span className="neg">ask {s.bestAsk ?? '–'}</span>
                          <span className="muted"> · last {s.last ?? '–'}</span>
                        </div>
                        {t.result && t.result.ownerPos[s.index] !== null && (
                          <div className={cx('small', (t.result.ownerPos[s.index] ?? 0) < 0 && 'neg')}>owner: {ownText(t.result.ownerPos[s.index])}</div>
                        )}
                      </div>
                    );
                  })}
                </div>
                {t.form4 && (
                  <div className="small muted" style={{ marginTop: 6 }}>
                    Form 4 ({t.form4.label.replace(/^Hand \d+: /, '')}):{' '}
                    {t.form4.positions.map((p, i) =>
                      p === null ? null : (
                        <span key={i} className={cx(p < 0 && 'neg', p > 0 && 'pos')} style={{ marginRight: 12 }}>
                          {`${seatName(i)} owner ${ownText(p)}`}
                        </span>
                      ),
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className="panel throw-screen-tape">
            <h3>Tape</h3>
            {g.tape.length === 0 && <div className="muted small">No trades yet this hand.</div>}
            {g.tape.map((x) => (
              <div key={x.id} className="num">
                {x.table}·S{x.seat + 1} <b>{x.qty}</b> @ {x.price}
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

function ScreenReveal({ t }: { t: ThrowScreenView['tables'][number] }) {
  const r = t.result!;
  return (
    <div className="panel">
      <h3>
        Table {t.label}, hand {r.hand}: {r.winners.map((w) => `${seatName(w)} (${r.totals[w]})`).join(' & ')}
      </h3>
      <div className="small">
        {r.owners.map((o, i) =>
          o ? (
            <span key={i} className={cx(r.suspectedThrow[i] && 'neg')} style={{ marginRight: 14 }}>
              {o.name} ({seatName(i)}): {ownText(r.ownerPos[i])}
              {r.suspectedThrow[i] && <span className="throw-badge">THROWN?</span>}
            </span>
          ) : null,
        )}
      </div>
    </div>
  );
}
