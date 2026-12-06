import { useEffect, useRef, useState } from 'react';
import type { Ack } from '../../../../shared/types';
import { Countdown } from '../../components/common';
import { cx, money, pnlClass } from '../../util';
import { Die, ProbBar, RulesText, SeatDice, type ThrowPlayerView, bustFaces, ownText, seatName, signed } from './common';

type Emit = (event: string, payload?: unknown) => Promise<Ack>;
type Seat = ThrowPlayerView['seats'][number];

export function ThrowPlayer({ g, emit, roundId, label, practice }: { g: ThrowPlayerView; emit: Emit; roundId: string; label: string; practice: boolean }) {
  // On a phone the seats scroll sideways: start the row at your own seat (no effect on wide screens).
  const seatsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = seatsRef.current;
    const mine = row?.querySelector<HTMLElement>('.throw-seat.mine');
    if (row && mine && row.scrollWidth > row.clientWidth) row.scrollLeft = mine.offsetLeft - row.offsetLeft - 8;
  }, [g.mySeat, g.hand]);
  const [error, setError] = useState<string | null>(null);
  const [entry, setEntry] = useState<Record<number, { price: string; qty: string }>>({});
  const [rulesOpen, setRulesOpen] = useState(g.hand <= 1 && g.drawRound === 0);
  const finished = g.status === 'finished';
  const me = g.seats[g.mySeat];

  async function act(action: unknown) {
    const res = await emit('action', { roundId, action });
    setError(res.ok ? null : res.error ?? 'Something went wrong.');
    return res;
  }

  const getEntry = (i: number) => entry[i] ?? { price: '', qty: '1' };
  const setPrice = (i: number, price: number | string) => setEntry((e) => ({ ...e, [i]: { ...getEntry(i), price: String(price) } }));
  const setQty = (i: number, qty: string) => setEntry((e) => ({ ...e, [i]: { ...getEntry(i), qty } }));

  return (
    <div className="throw-player">
      <div className="panel throw-head">
        <div>
          <div className="muted small">
            Throw · {label} {practice && !/practice/i.test(label) && <span className="pill practice">practice</span>}
          </div>
          <div style={{ fontSize: '1.15rem', fontWeight: 700 }}>
            Table {g.table.label} · Hand {g.hand}/{g.hands} · <span className={cx(g.phase === 'decide' && 'warn')}>{g.phaseLabel}</span>
          </div>
        </div>
        <div style={{ flex: 1 }} />
        <div className="throw-head-stat">
          <div className="muted small" title="Profit from the hands already finished">Profit so far</div>
          <div className={cx('num', pnlClass(finished || g.phase === 'settle' ? g.cash : g.roundPnl))} style={{ fontWeight: 700 }}>
            {money(finished || g.phase === 'settle' ? g.cash : g.roundPnl)}
          </div>
        </div>
        {!finished && g.phase !== 'settle' && (
          <div className="throw-head-stat">
            <div className="muted small" title="Money you've paid for contracts (−) or received for selling them (+) this hand. Contracts pay $100 or $0 at the reveal; each seat shows what you'd make if it wins.">Cash paid / received this hand</div>
            <div className={cx('num', pnlClass(g.handCash))} style={{ fontWeight: 700 }}>
              {money(g.handCash, true)}
            </div>
          </div>
        )}
        {!finished && (
          <div className="throw-head-stat" style={{ minWidth: 80 }}>
            <div className="muted small">{g.status === 'paused' ? 'Paused' : 'Ends in'}</div>
            <Countdown endsAt={g.phaseEndsAt} pausedMs={g.pausedRemainingMs} className="throw-clock" />
          </div>
        )}
      </div>

      {error && <div className="banner bad">{error}</div>}

      {g.phase === 'decide' && !finished && (
        <div className={cx('throw-decide', g.canDecide && 'mine')}>
          {g.canDecide ? (
            <>
              <span>
                <b>Your seat ({seatName(g.mySeat)})</b>: total <b className="num">{me.total}</b>.{' '}
                {me.busted ? (
                  <>
                    <b className="neg">You&apos;re bust</b> (only you know). Rolling or stopping changes nothing for your seat, only what others think.
                  </>
                ) : me.hidden ? (
                  <>
                    Rolling busts you on {bustFaces(me.hidden)} ({me.hidden[0] === me.hidden[1] ? '1 in 6' : '1 in 3'}).
                  </>
                ) : null}
              </span>
              <button className={cx('throw-hit', me.myDecision === 'roll' && 'chosen')} onClick={() => act({ type: 'decide', choice: 'roll' })}>
                ROLL
              </button>
              <button className={cx('throw-stand', me.myDecision === 'stop' && 'chosen')} onClick={() => act({ type: 'decide', choice: 'stop' })}>
                STOP
              </button>
              <span className="muted small">{me.myDecision ? `You chose ${me.myDecision.toUpperCase()} (you can change it until time runs out)` : `No choice = roll while under ${g.rules.houseRollBelow}`}</span>
            </>
          ) : (
            <span className="muted">Owners are choosing to roll or stop. Trading stays open.</span>
          )}
        </div>
      )}

      {g.result && <Reveal g={g} />}

      <div ref={seatsRef} className="throw-seats" style={{ gridTemplateColumns: `repeat(${g.seats.length}, minmax(0, 1fr))`, ['--seat-count' as string]: g.seats.length }}>
        {g.seats.map((seat) => (
          <SeatColumn
            key={seat.index}
            g={g}
            seat={seat}
            entry={getEntry(seat.index)}
            onPrice={(p) => setPrice(seat.index, p)}
            onQty={(q) => setQty(seat.index, q)}
            act={act}
          />
        ))}
      </div>

      <div className="throw-bottom">
        <div className="panel">
          <h3>Market check</h3>
          <div className="small">
            Sum of best bids <b className="num">{g.sumBids ?? '–'}</b> · sum of best asks <b className="num">{g.sumAsks ?? '–'}</b>
          </div>
          <div className="muted small" style={{ marginTop: 2 }}>
            One seat always pays 100. {g.sumBids !== null && g.sumBids > 100 ? <b className="pos">Bids add to over 100: selling every seat locks in a profit (if you can).</b> : g.sumAsks !== null && g.sumAsks < 100 ? <b className="pos">Asks add to under 100: buying every seat locks in a profit.</b> : 'No free lunch right now.'}
          </div>
          {g.myHistory.length > 0 && (
            <div className="small" style={{ marginTop: 8 }}>
              Hands:{' '}
              {g.myHistory.map((h) => (
                <span key={h.hand} className={cx('num', pnlClass(h.pnl))} style={{ marginRight: 8 }}>
                  #{h.hand} {money(h.pnl, true)}
                </span>
              ))}
            </div>
          )}
        </div>
        <div className="panel throw-tape">
          <h3>Tape (this hand)</h3>
          {g.tape.length === 0 && <div className="muted small">No trades yet.</div>}
          {g.tape.map((x) => (
            <div key={x.id} className={cx('small num', x.mine === 'buy' && 'pos', x.mine === 'sell' && 'neg')}>
              {seatName(x.seat)} · {x.qty} @ {x.price}
              {x.mine ? ` (you ${x.mine === 'buy' ? 'bought' : 'sold'})` : ''}
            </div>
          ))}
        </div>
        <div className="panel">
          {g.rules.form4 === 'phase' && (
            <>
              <h3>Form 4: owners&apos; positions in their own seat</h3>
              {g.form4.length === 0 ? (
                <div className="muted small">Published after each trading window.</div>
              ) : (
                <table className="small">
                  <tbody>
                    {g.form4
                      .slice()
                      .reverse()
                      .slice(0, 3)
                      .map((f) => (
                        <tr key={f.label}>
                          <td className="muted">{f.label.replace(/^Hand \d+: /, '')}</td>
                          {f.positions.map((p, i) => (
                            <td key={i} className={cx('num r', p !== null && p < 0 && 'neg', p !== null && p > 0 && 'pos')}>
                              {p === null ? '' : `S${i + 1} ${ownText(p)}`}
                            </td>
                          ))}
                        </tr>
                      ))}
                  </tbody>
                </table>
              )}
            </>
          )}
          <details open={rulesOpen} onToggle={(e) => setRulesOpen((e.target as HTMLDetailsElement).open)} style={{ marginTop: g.rules.form4 === 'phase' ? 8 : 0 }}>
            <summary>Rules for this round</summary>
            <div style={{ marginTop: 6 }}>
              <RulesText rules={g.rules} />
            </div>
          </details>
        </div>
      </div>

      {g.final && (
        <div className="panel">
          <h2>Round over</h2>
          <p>
            Your P&amp;L <b className={cx('num', pnlClass(g.final.pnl))}>{money(g.final.pnl)}</b>
            {g.rules.dealMode === 'duplicate' && (
              <>
                {' '}
                · score (vs. players with the same cards) <b className={cx('num', pnlClass(g.final.score))}>{money(g.final.score)}</b>
              </>
            )}
          </p>
          <table style={{ maxWidth: 520 }}>
            <thead>
              <tr>
                <th>Table {g.table.label}</th>
                <th className="r">P&amp;L</th>
                {g.rules.dealMode === 'duplicate' && <th className="r">Score</th>}
              </tr>
            </thead>
            <tbody>
              {g.final.table.map((r) => (
                <tr key={r.id} className={r.id === g.me ? 'me' : undefined}>
                  <td>{r.name}</td>
                  <td className={cx('r num', pnlClass(r.pnl))}>{money(r.pnl)}</td>
                  {g.rules.dealMode === 'duplicate' && <td className={cx('r num', pnlClass(r.score))}>{money(r.score)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function SeatColumn({
  g,
  seat,
  entry,
  onPrice,
  onQty,
  act,
}: {
  g: ThrowPlayerView;
  seat: Seat;
  entry: { price: string; qty: string };
  onPrice: (p: number | string) => void;
  onQty: (q: string) => void;
  act: (a: unknown) => Promise<Ack>;
}) {
  const winner = g.result?.winners.includes(seat.index);
  const price = Number(entry.price);
  const qty = Math.max(1, Math.round(Number(entry.qty) || 1));
  const validPrice = Number.isInteger(price) && price >= 1 && price <= 99;
  const status = g.result ? (seat.busted ? 'bust' : winner ? 'winner' : `${seat.total}`) : seat.busted ? 'bust' : seat.active ? 'live' : 'done';
  const place = (side: 'buy' | 'sell', p: number, ioc = false) => act({ type: 'order', seat: seat.index, side, price: p, qty, ioc });
  // your profit this hand if this seat wins outright: cash already paid or received, plus $100 per contract held, plus the owner bonus
  const ifWins = g.handCash + 100 * seat.myPos + (seat.mine ? g.rules.ownerBonus : 0);
  // best offer and best bid sit next to the middle line
  const asks = seat.asks.slice(0, 3).reverse();
  const bids = seat.bids.slice(0, 3);
  const pad = (n: number, key: string) =>
    Array.from({ length: Math.max(0, n) }, (_, k) => (
      <div key={`${key}pad${k}`} className="empty">
        <span />
        <span />
      </div>
    ));
  return (
    <div className={cx('throw-seat', seat.mine && 'mine', winner && 'winner')} data-seat={seat.index}>
      <div className="throw-seat-head">
        <b>{seatName(seat.index)}</b>
        <span className={cx('pill', status === 'live' && 'live', status === 'winner' && 'live')}>{status}</span>
      </div>
      <div className="small throw-owner">
        {seat.owner ? (
          <>
            {seat.owner.name}
            {seat.mine && <b className="pos"> · YOU</b>}
          </>
        ) : (
          <span className="muted">House (rolls while under {g.rules.houseRollBelow})</span>
        )}
      </div>
      <div className="throw-seat-cards">
        <SeatDice hidden={seat.hidden} secretCount={g.rules.secretDice} up={seat.up} drawn={seat.drawn} />
        <div className="small muted throw-seat-sum">
          {seat.total !== null ? (
            <>
              total <b className="throw-total">{seat.total}</b>
              {seat.busted && <span className="neg"> · bust{seat.mine && !g.result ? ' (only you know)' : ''}</span>}
            </>
          ) : (
            <>
              face-up {seat.showing} + 2 secret
            </>
          )}
        </div>
      </div>
      <ProbBar value={seat.implied} win={winner} />
      {!g.result && (
        <div className={cx('throw-ifwin small', ifWins > 0 && 'pos', ifWins < 0 && 'neg')} title="Your profit this hand if this seat wins, given your trades so far">
          If it wins, you {ifWins >= 0 ? 'make' : 'lose'} <b className="num">{money(Math.abs(ifWins))}</b>
        </div>
      )}
      <div className="throw-ladder num">
        {/* labels sit right next to their prices; padding keeps every seat's middle line level */}
        {pad(3 - Math.max(1, asks.length), 'a')}
        <div className="side-label">
          <span>Offers: you can buy at</span>
          <span>qty</span>
        </div>
        {asks.length === 0 && <div className="none">no offers yet</div>}
        {asks.map((lv, k) => (
          <div key={`a${k}`} className={cx('ask', lv.mine > 0 && 'mineq')} onClick={() => onPrice(lv.price)} title="Click to use this price">
            <span>{lv.price}</span>
            <span>{lv.qty}</span>
          </div>
        ))}
        <div className="mid small">
          <span>
            last trade {seat.last ?? '–'} · you hold <b className={cx(seat.myPos > 0 && 'pos', seat.myPos < 0 && 'neg')}>{signed(seat.myPos)}</b>
          </span>
        </div>
        <div className="side-label">
          <span>Bids: you can sell at</span>
          <span>qty</span>
        </div>
        {bids.length === 0 && <div className="none">no bids yet</div>}
        {bids.map((lv, k) => (
          <div key={`b${k}`} className={cx('bid', lv.mine > 0 && 'mineq')} onClick={() => onPrice(lv.price)} title="Click to use this price">
            <span>{lv.price}</span>
            <span>{lv.qty}</span>
          </div>
        ))}
        {pad(3 - Math.max(1, bids.length), 'b')}
      </div>
      <div className="throw-entry-label small muted">
        <span>Post your own: price</span>
        <span>how many</span>
      </div>
      <div className="throw-entry">
        <input className="num" placeholder="price" value={entry.price} onChange={(e) => onPrice(e.target.value.replace(/\D/g, '').slice(0, 2))} aria-label={`${seatName(seat.index)} price`} />
        <input className="num" value={entry.qty} onChange={(e) => onQty(e.target.value.replace(/\D/g, '').slice(0, 3))} aria-label={`${seatName(seat.index)} quantity`} />
      </div>
      <div className="throw-entry">
        <button className="throw-buy" disabled={!g.canTrade || !validPrice || seat.cap.buy === 0} onClick={() => place('buy', price)}>
          Bid
        </button>
        <button className="throw-sell" disabled={!g.canTrade || !validPrice || seat.cap.sell === 0} onClick={() => place('sell', price)}>
          Offer
        </button>
      </div>
      <div className="throw-entry">
        <button className="small" disabled={!g.canTrade || seat.takeAsk === null || seat.cap.buy === 0} onClick={() => seat.takeAsk !== null && place('buy', seat.takeAsk, true)} title="Buy now at the best offer from someone else">
          {seat.takeAsk !== null ? `Buy at ${seat.takeAsk}` : 'Buy'}
        </button>
        <button className="small" disabled={!g.canTrade || seat.takeBid === null || seat.cap.sell === 0} onClick={() => seat.takeBid !== null && place('sell', seat.takeBid, true)} title="Sell now at the best bid from someone else">
          {seat.takeBid !== null ? `Sell at ${seat.takeBid}` : 'Sell'}
        </button>
      </div>
      {seat.myOrders.length > 0 && (
        <div className="small throw-myorders">
          {seat.myOrders.map((o) => (
            <span key={o.id} className={o.side === 'buy' ? 'pos' : 'neg'}>
              {o.side === 'buy' ? 'bid' : 'offer'} {o.qty}@{o.price}{' '}
            </span>
          ))}
          <button className="small" onClick={() => act({ type: 'cancelAll', seat: seat.index })}>
            cancel
          </button>
        </div>
      )}
    </div>
  );
}

function Reveal({ g }: { g: ThrowPlayerView }) {
  const r = g.result!;
  const myPnl = g.myHistory.find((h) => h.hand === r.hand)?.pnl ?? 0;
  const winText = r.winners.map((w) => `${seatName(w)} (${r.totals[w]})`).join(' and ');
  return (
    <div className="panel throw-reveal">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h2 style={{ margin: 0 }}>
          Hand {r.hand}: {winText} {r.winners.length > 1 ? 'split it' : 'wins'}
        </h2>
        <span>
          Your hand P&amp;L <b className={cx('num', pnlClass(myPnl))}>{money(myPnl, true)}</b>
        </span>
      </div>
      <div className="throw-reveal-grid">
        {r.owners.map((o, i) => (
          <div key={i} className={cx('throw-reveal-seat', r.winners.includes(i) && 'winner', r.suspectedThrow[i] && 'thrown')}>
            <div className="small">
              <b>{seatName(i)}</b> {o ? o.name : 'House'}
            </div>
            <div className="small">
              {r.hidden[i].map((d, k) => (
                <Die key={k} value={d} size="sm" secret />
              ))}{' '}
              → <b>{r.totals[i]}</b>
              {r.busted[i] ? <span className="neg"> bust (rolled {r.drawn[i].filter((d) => r.hidden[i].includes(d)).slice(0, 1).join('')})</span> : ''}
            </div>
            {o && <div className={cx('small', (r.ownerPos[i] ?? 0) < 0 && 'neg')}>owner: {ownText(r.ownerPos[i])}</div>}
            {r.suspectedThrow[i] && (
              <div className="small neg">
                <span className="throw-badge">THROWN?</span> owner was short and sank it ({r.busted[i] ? 'rolled into a bust' : `stopped at ${r.totals[i]}`})
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
