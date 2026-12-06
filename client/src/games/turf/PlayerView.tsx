import { useMemo, useState } from 'react';
import type { Ack } from '../../../../shared/types';
import { STORE_SIZES, type StoreSize } from '../../../../shared/turf';
import { Countdown } from '../../components/common';
import { cx, money, pnlClass } from '../../util';
import { type MapStore, RulesText, SIZE_LABEL, type TurfPlayerView, TurfMapCanvas, colorOf, eventBadge, lastStores, previewAt, sizeCostText } from './common';

type Emit = (event: string, payload?: unknown) => Promise<Ack>;

export function TurfPlayer({ g, emit, roundId, label, practice }: { g: TurfPlayerView; emit: Emit; roundId: string; label: string; practice: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [hover, setHover] = useState<{ x: number; y: number } | null>(null);
  const [rulesOpen, setRulesOpen] = useState(g.turn === 1);
  const finished = g.status === 'finished';
  const placing = g.phase === 'place' && !finished;
  const myLast = g.last?.[g.myIndex] ?? null;
  const moved = !!(g.myPos && myLast && (g.myPos.x !== myLast.x || g.myPos.y !== myLast.y));

  async function act(action: unknown) {
    const res = await emit('action', { roundId, action });
    setError(res.ok ? null : res.error ?? 'Something went wrong.');
    return res;
  }

  // During a turn: everyone's stores from last turn, plus your new spot as a ring. During results:
  // the turn that just ended.
  const stores: MapStore[] = useMemo(() => lastStores(g), [g]);
  const ghost = placing && g.myPos ? { ...g.myPos, size: g.mySize } : null;
  const here = hover && placing && g.rules.preview ? previewAt(g, hover.x, hover.y) : null;
  // the fee you'd pay this turn for ending up on that square (none if it's where you stood last turn)
  const feeIfMoveTo = (c: { x: number; y: number }) => (myLast && (myLast.x !== c.x || myLast.y !== c.y) ? g.rules.moveFee : 0);
  const mine = placing && g.rules.preview && g.myPos ? previewAt(g, g.myPos.x, g.myPos.y) : null;
  const last = g.lastTurn;
  const myLastRow = last?.rows.find((r) => r.id === g.me) ?? null;

  return (
    <div className="turf-player">
      <div className="panel turf-head">
        <div>
          <div className="muted small">
            Turf · {label} {practice && !/practice/i.test(label) && <span className="pill practice">practice</span>}
          </div>
          <div style={{ fontSize: '1.15rem', fontWeight: 700 }}>
            {finished ? 'Round over' : `Turn ${g.turn} of ${g.turns}`} {!finished && <>· <span className={cx(placing && 'warn')}>{g.phaseLabel}</span></>}
            {g.turnWeight === 2 && !finished && <span className="pill live" style={{ marginLeft: 8 }}>customers count double</span>}
          </div>
        </div>
        <div style={{ flex: 1 }} />
        <div className="turf-head-stat">
          <div className="muted small">Your profit so far</div>
          <div className={cx('num', pnlClass(g.myTotal))} style={{ fontWeight: 700 }}>
            {money(g.myTotal)}
          </div>
        </div>
        {!finished && (
          <div className="turf-head-stat" style={{ minWidth: 80 }}>
            <div className="muted small">{g.status === 'paused' ? 'Paused' : placing ? 'Turn ends in' : 'Next turn in'}</div>
            <Countdown endsAt={g.phaseEndsAt} pausedMs={g.pausedRemainingMs} className="turf-clock" />
          </div>
        )}
      </div>

      {error && <div className="banner bad">{error}</div>}
      {g.event && !finished && placing && <div className="banner turf-event">This turn: {g.event.text}</div>}
      {g.phase === 'reveal' && !finished && myLastRow && (
        <div className="banner turf-result">
          Turn {last!.turn}: you won <b className="num">{Math.round(myLastRow.customers).toLocaleString('en-US')}</b> customers
          {myLastRow.moveFee + myLastRow.sizeCost > 0 && <> and paid {money(myLastRow.moveFee + myLastRow.sizeCost)}</>} ·{' '}
          <b className={cx('num', pnlClass(myLastRow.profit))}>{money(myLastRow.profit, true)}</b>
          {last!.weight === 2 && ' (customers counted double)'} · {ordinal(myLastRow.rank)} of {last!.rows.length} this turn
        </div>
      )}

      <div className="turf-layout">
        <div className="panel turf-map-panel">
          <TurfMapCanvas
            map={g.map}
            stores={stores}
            tint={g.phase === 'reveal' || finished ? 'all' : 'mine'}
            me={g.myIndex}
            ghost={ghost}
            eventSpot={g.event ? { spot: g.event.spot, badge: eventBadge(g.event) } : null}
            onPick={placing && g.canPlace ? (x, y) => void act({ type: 'place', x, y }) : undefined}
            onHover={setHover}
          />
          <div className="muted small turf-legend">
            Brighter = more customers. {stores.length > 0 ? (placing ? 'Dots and lines: where everyone was at the end of last turn (shaded: your area).' : 'Lines split the city between the stores.') : 'Nobody has a store yet.'}{' '}
            {placing && 'Click or tap a square to put your store there.'}
          </div>
        </div>

        <div className="stack turf-side">
          {!finished && (
            <div className={cx('panel turf-mine', placing && !g.myPos && 'attention')}>
              <h3>Your store</h3>
              {!g.myPos ? (
                <p className="warn" style={{ margin: 0 }}>
                  {placing ? <>Not placed yet: click the map. No store = no customers this turn.</> : 'You had no store this turn.'}
                </p>
              ) : (
                <p style={{ margin: 0 }}>
                  <span className="turf-swatch" style={{ background: colorOf(g.myIndex) }} />
                  {myLast ? (moved ? <>Moving to a new spot{g.rules.moveFee > 0 && <>: <b className="neg">{money(g.rules.moveFee)} fee</b> this turn</>}.</> : <>Staying where you were (no fee).</>) : <>Placed.</>}{' '}
                  {placing && <span className="muted small">Click or tap elsewhere to change it until the turn ends.</span>}
                </p>
              )}
              {g.rules.sizes && (
                <div className="turf-sizes">
                  {STORE_SIZES.map((s) => (
                    <button key={s} className={cx(g.mySize === s && 'chosen')} disabled={!placing} onClick={() => act({ type: 'size', size: s as StoreSize })}>
                      <b>{SIZE_LABEL[s]}</b>
                      <span className="small muted">
                        reach {g.rules.reach[s]}× · {sizeCostText(g.rules, s)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
              {g.rules.preview && placing && (
                <div className="turf-preview small">
                  {g.last ? (
                    <>
                      <div>
                        {hover ? <>Square you&apos;re pointing at: </> : <>Point at a square (or tap one) to see: </>}
                        <b className="num">{here !== null ? `≈ ${Math.round(here).toLocaleString('en-US')} customers` : '–'}</b>
                        {here !== null && hover && feeIfMoveTo(hover) > 0 && <span className="muted"> − {money(feeIfMoveTo(hover))} to move = ≈ {money(here - feeIfMoveTo(hover))}</span>}
                      </div>
                      {mine !== null && (
                        <div>
                          Your spot now: <b className="num">≈ {Math.round(mine).toLocaleString('en-US')} customers</b>
                          {moved && g.rules.moveFee > 0 && <span className="muted"> − {money(g.rules.moveFee)} to move = ≈ {money(mine - g.rules.moveFee)}</span>}
                        </div>
                      )}
                      <div className="muted">…if everyone else stays where they were last turn. They won&apos;t all stay.</div>
                    </>
                  ) : (
                    <div className="muted">First turn: nobody knows where anyone else will go.</div>
                  )}
                </div>
              )}
              {placing && (
                <div className="row" style={{ marginTop: 8 }}>
                  <button className={cx('primary', g.myLocked && 'done')} disabled={!g.myPos || !g.canPlace} onClick={() => act({ type: 'lock', locked: !g.myLocked })}>
                    {g.myLocked ? "Done ✓ (undo)" : "I'm done"}
                  </button>
                  <span className="muted small">
                    {g.myLocked ? 'Locked in. Changing your spot un-does this. ' : ''}
                    {g.placedCount} of {g.players.length} placed · {g.lockedCount} done. When everyone is done, the turn ends early.
                  </span>
                </div>
              )}
            </div>
          )}

          {last && !finished && (
            <div className="panel">
              <h3>
                Turn {last.turn} {g.phase === 'reveal' ? 'results' : '(last turn)'}
              </h3>
              {last.event && <div className="small muted">{last.event}</div>}
              <table className="small turf-table">
                <tbody>
                  {last.rows.slice(0, 5).map((r) => (
                    <tr key={r.id} className={r.id === g.me ? 'me' : undefined}>
                      <td className="num">{r.rank}</td>
                      <td>
                        <span className="turf-swatch" style={{ background: colorOf(g.players.findIndex((p) => p.id === r.id)) }} />
                        {r.name}
                      </td>
                      <td className="r num">{Math.round(r.customers).toLocaleString('en-US')}</td>
                      <td className={cx('r num', pnlClass(r.profit))}>{money(r.profit)}</td>
                    </tr>
                  ))}
                  {myLastRow && myLastRow.rank > 5 && (
                    <tr className="me">
                      <td className="num">{myLastRow.rank}</td>
                      <td>You</td>
                      <td className="r num">{Math.round(myLastRow.customers).toLocaleString('en-US')}</td>
                      <td className={cx('r num', pnlClass(myLastRow.profit))}>{money(myLastRow.profit)}</td>
                    </tr>
                  )}
                </tbody>
              </table>
              <div className="muted small">Customers and profit, top 5 for that turn.</div>
            </div>
          )}

          {g.myHistory.length > 0 && (
            <div className="panel">
              <h3>Your turns</h3>
              <table className="small turf-table">
                <thead>
                  <tr>
                    <th>Turn</th>
                    <th className="r">Customers</th>
                    <th className="r">Costs</th>
                    <th className="r">Profit</th>
                    <th className="r">Rank</th>
                  </tr>
                </thead>
                <tbody>
                  {g.myHistory.map((h) => (
                    <tr key={h.turn}>
                      <td>
                        {h.turn}
                        {h.weight === 2 ? ' (×2)' : ''}
                      </td>
                      <td className="r num">{Math.round(h.customers).toLocaleString('en-US')}</td>
                      <td className="r num">{h.moveFee + h.sizeCost > 0 ? money(-(h.moveFee + h.sizeCost)) : '–'}</td>
                      <td className={cx('r num', pnlClass(h.profit))}>{money(h.profit)}</td>
                      <td className="r num">
                        {h.rank}/{h.of}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {!finished && (
            <div className="panel">
              <details open={rulesOpen} onToggle={(e) => setRulesOpen((e.target as HTMLDetailsElement).open)}>
                <summary>Rules for this round</summary>
                <div style={{ marginTop: 6 }}>
                  <RulesText rules={g.rules} />
                </div>
              </details>
            </div>
          )}
        </div>
      </div>

      {g.final && (
        <div className="panel">
          <h2>Round over</h2>
          <p>
            You finished <b>{ordinal(g.final.rank)}</b> of {g.final.of} with <b className={cx('num', pnlClass(g.final.total))}>{money(g.final.total)}</b>.
            {g.myHistory.some((h) => !h.store) && (
              <span className="muted">
                {' '}
                You had no store in {g.myHistory.filter((h) => !h.store).length} of {g.myHistory.length} turns (no store, no customers).
              </span>
            )}
          </p>
          <table style={{ maxWidth: 520 }} className="turf-table">
            <tbody>
              {g.final.leaderboard.map((r) => (
                <tr key={r.id} className={r.id === g.me ? 'me' : undefined}>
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
      )}
    </div>
  );
}

export function ordinal(n: number): string {
  const s = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th';
  return `${n}${s}`;
}
