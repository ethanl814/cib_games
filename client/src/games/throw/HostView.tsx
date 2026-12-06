import { useState } from 'react';
import type { Ack } from '../../../../shared/types';
import { Countdown } from '../../components/common';
import { cx, money, pnlClass } from '../../util';
import { Die, type ThrowHostView, seatName, signed } from './common';

type HostCmd = (cmd: string, args?: unknown) => Promise<Ack>;

const PHASES: { key: string; label: string; setting: 'tradeSeconds' | 'decideSeconds' | 'drawTradeSeconds' | 'revealSeconds' }[] = [
  { key: 'trade', label: 'Opening', setting: 'tradeSeconds' },
  { key: 'decide', label: 'Decide', setting: 'decideSeconds' },
  { key: 'drawTrade', label: 'After roll', setting: 'drawTradeSeconds' },
  { key: 'reveal', label: 'Reveal', setting: 'revealSeconds' },
];

export function ThrowHost({ g, cmd, connected }: { g: ThrowHostView; cmd: HostCmd; connected: Record<string, boolean> }) {
  const live = g.status !== 'finished';
  const [secs, setSecs] = useState<Record<string, string>>(() => Object.fromEntries(PHASES.map((p) => [p.key, String(g.settings[p.setting])])));
  return (
    <div className="stack">
      <div className="panel row">
        <div>
          <div className="muted small">Hand</div>
          <div className="num" style={{ fontSize: '1.3rem', fontWeight: 700 }}>
            {g.hand} / {g.hands}
          </div>
        </div>
        <div>
          <div className="muted small">Phase</div>
          <div>
            <b>{g.phaseLabel}</b>
          </div>
        </div>
        {live && (
          <div>
            <div className="muted small">Ends in</div>
            <Countdown endsAt={g.phaseEndsAt} pausedMs={g.pausedRemainingMs} />
          </div>
        )}
        <div className="muted small">fair-value sim {g.mcMs} ms</div>
        <div style={{ flex: 1 }} />
        {live && (
          <button onClick={() => cmd('round.game', { cmd: 'advance' })} title="End the current phase now">
            Next phase now
          </button>
        )}
      </div>
      {live && (
        <div className="panel row small">
          <span className="muted">Seconds per phase (applies from the next phase):</span>
          {PHASES.map((p) => (
            <span key={p.key} className="row" style={{ gap: 4 }}>
              {p.label}
              <input type="number" min={3} max={300} style={{ width: 64 }} value={secs[p.key]} onChange={(e) => setSecs((s) => ({ ...s, [p.key]: e.target.value }))} />
              <button className="small" onClick={() => cmd('round.game', { cmd: 'setSeconds', args: { phase: p.key, seconds: Number(secs[p.key]) } })}>
                set
              </button>
            </span>
          ))}
        </div>
      )}

      {g.tables.map((t) => (
        <div key={t.label} className="panel">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <h2 style={{ margin: 0 }}>Table {t.label}</h2>
            <span className="muted small num">
              Σ bids {t.sumBids ?? '–'} · Σ asks {t.sumAsks ?? '–'} · house MM cash {money(t.houseCash)}
            </span>
          </div>
          <div className="scroll">
            <table style={{ marginTop: 6 }}>
              <thead>
                <tr>
                  <th>Seat</th>
                  <th>Owner</th>
                  <th>Dice (secret | face-up · rolled)</th>
                  <th className="r">Total</th>
                  <th>State</th>
                  <th className="r">Fair</th>
                  <th className="r">Bid / ask</th>
                  <th className="r">Last</th>
                  <th>Next rolls</th>
                </tr>
              </thead>
              <tbody>
                {t.seats.map((s) => (
                  <tr key={s.index} className={t.result?.winners.includes(s.index) ? 'me' : undefined}>
                    <td>{seatName(s.index)}</td>
                    <td>
                      {s.owner ? (
                        <>
                          <span className={cx('dot', connected[s.owner.id] ? 'on' : 'off')} />
                          {s.owner.name}
                        </>
                      ) : (
                        <span className="muted">House</span>
                      )}
                    </td>
                    <td>
                      <span data-hidden={`${t.label}-${s.index}`}>
                        {s.hidden.map((d, k) => (
                          <Die key={k} value={d} size="sm" secret />
                        ))}
                      </span>{' '}
                      | <Die value={s.up} size="sm" />
                      {s.drawn.map((d, k) => (
                        <Die key={k} value={d} size="sm" bust={s.hidden.includes(d)} />
                      ))}
                    </td>
                    <td className="r num">{s.total}</td>
                    <td className="small">
                      {s.busted ? <span className="neg">bust</span> : s.active ? 'live' : 'stopped'}
                      {s.decision ? ` · chose ${s.decision}` : ''}
                    </td>
                    <td className="r num">{s.fair}</td>
                    <td className="r num">
                      {s.bestBid ?? '–'} / {s.bestAsk ?? '–'}
                    </td>
                    <td className="r num">{s.last ?? '–'}</td>
                    <td className="small muted">{s.pile.slice(0, 2).join(' ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="scroll">
            <table style={{ marginTop: 8 }}>
              <thead>
                <tr>
                  <th>Positions</th>
                  {t.seats.map((s) => (
                    <th key={s.index} className="r">
                      S{s.index + 1}
                    </th>
                  ))}
                  <th className="r">This hand cash</th>
                  <th className="r">Round cash</th>
                </tr>
              </thead>
              <tbody>
                {t.positions.map((p) => (
                  <tr key={p.id}>
                    <td>{p.name}</td>
                    {p.pos.map((x, i) => (
                      <td key={i} className={cx('r num', x > 0 && 'pos', x < 0 && 'neg', t.seats[i].owner?.id === p.id && 'warn')}>
                        {x ? signed(x) : ''}
                      </td>
                    ))}
                    <td className={cx('r num', pnlClass(p.handCash))}>{money(p.handCash)}</td>
                    <td className={cx('r num', pnlClass(p.cash))}>{money(p.cash)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {t.result && (
            <div className="small" style={{ marginTop: 6 }}>
              <b>
                Hand {t.result.hand}: {t.result.winners.map((w) => seatName(w)).join(' & ')} won.
              </b>{' '}
              {t.result.suspectedThrow.some(Boolean) && <span className="neg">Suspected throw: {t.result.suspectedThrow.map((x, i) => (x ? seatName(i) : null)).filter(Boolean).join(', ')}</span>}
            </div>
          )}
          {t.tape.length > 0 && (
            <details style={{ marginTop: 6 }}>
              <summary>Tape with names ({t.tape.length})</summary>
              <div className="small num" style={{ maxHeight: 180, overflowY: 'auto' }}>
                {t.tape.map((x) => (
                  <div key={x.id}>
                    H{x.hand} {seatName(x.seat)}: {x.buyerName} bought {x.qty} @ {x.price} from {x.sellerName}
                  </div>
                ))}
              </div>
            </details>
          )}
        </div>
      ))}
    </div>
  );
}
