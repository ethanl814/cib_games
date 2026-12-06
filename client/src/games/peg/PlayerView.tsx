import { useState } from 'react';
import type { Ack } from '../../../../shared/types';
import { Countdown } from '../../components/common';
import { cx, money, pnlClass, pts } from '../../util';
import {
  HistoryTable,
  OutcomeBanner,
  type PegPlayerView,
  PressureBars,
  RulesText,
  SignalStrip,
  halfWidthLabel,
  pctText,
  phaseLabel,
  statementText,
  thetaText,
} from './common';

type Emit = (event: string, payload?: unknown) => Promise<Ack>;

export function PegPlayer({ g, emit, roundId, label, practice }: { g: PegPlayerView; emit: Emit; roundId: string; label: string; practice: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const act = async (action: unknown) => {
    const res = await emit('action', { roundId, action });
    setError(res.ok ? null : res.error ?? 'Something went wrong.');
    return res;
  };
  const finished = g.status === 'finished';

  return (
    <div className="stack">
      <Header g={g} label={label} practice={practice} />
      {error && <div className="banner bad">{error}</div>}
      {finished ? (
        <Final g={g} />
      ) : (
        <>
          {g.reveal && <RevealPanel g={g} />}
          {g.committee ? <CommitteeConsole g={g} act={act} /> : g.role === 'speculator' && g.speculator && !g.reveal ? <SpeculatorConsole g={g} act={act} /> : null}
        </>
      )}
    </div>
  );
}

function Header({ g, label, practice }: { g: PegPlayerView; label: string; practice: boolean }) {
  const finished = g.status === 'finished';
  const ep = g.current;
  return (
    <div className="panel peg-head">
      <div>
        <div className="muted small">
          The Peg · {label} {practice && !/practice/i.test(label) && <span className="pill practice">practice</span>}
        </div>
        <div style={{ fontSize: '1.2rem', fontWeight: 700 }}>
          {finished ? (
            'Round over'
          ) : (
            <>
              Episode {g.episode}/{g.totalEpisodes} · Round {g.round}/{g.roundsPerEpisode}
              {g.role === 'committee' && <span className="pill peg-role-pill">you&apos;re on the committee</span>}
            </>
          )}
        </div>
        {ep && (
          <div className="small muted">
            Committee {ep.label}: {ep.committee.map((m) => m.name).join(', ')}
          </div>
        )}
      </div>
      <div style={{ flex: 1 }} />
      {!finished && (
        <>
          <div style={{ textAlign: 'right' }}>
            <div className="muted small">{g.status === 'paused' ? 'Paused' : 'Now'}</div>
            <div className={cx('peg-phase', `peg-phase-${g.phase}`)}>{phaseLabel(g.phase, g.role)}</div>
          </div>
          <div style={{ textAlign: 'right', minWidth: 90 }}>
            <div className="muted small">Ends in</div>
            <Countdown endsAt={g.phaseEndsAt} pausedMs={g.pausedRemainingMs} className="big" />
          </div>
        </>
      )}
    </div>
  );
}

function PublicBoard({ g }: { g: PegPlayerView }) {
  const ep = g.current!;
  const rate = g.currentRate!;
  return (
    <div className="panel stack">
      <h3>Public board</h3>
      <OutcomeBanner outcome={ep.outcome ?? (ep.rounds.some((x) => x.broke) ? 'broken' : null)} round={ep.outcomeRound ?? ep.rounds.find((x) => x.broke)?.round} devaluedBy={ep.devaluedBy} />
      <div className="peg-tiles">
        <div className="stat">
          <div className="label">Rate {rate.locked ? 'this round' : '(last round)'}</div>
          <div className="value">{rate.rate}%</div>
        </div>
        <div className="stat">
          <div className="label">Reserves left</div>
          <div className="value">{ep.reservesLeft === null ? 'secret' : ep.reservesLeft.toFixed(2)}</div>
        </div>
      </div>
      <div className={cx('peg-statement', ep.statement && 'issued')}>{statementText(ep.statement)}</div>
      <PressureBars rounds={ep.rounds} totalRounds={g.roundsPerEpisode} width={500} height={130} />
      <HistoryTable rounds={ep.rounds} compact />
    </div>
  );
}

function SpeculatorConsole({ g, act }: { g: PegPlayerView; act: (a: unknown) => Promise<Ack> }) {
  const sp = g.speculator!;
  const rate = g.currentRate!;
  const r = g.rules;
  const lo = Math.max(0, sp.signal - 2 * sp.sigma);
  const hi = Math.min(1, sp.signal + 2 * sp.sigma);
  const open = g.phase === 'policy' || g.phase === 'attack';
  const breakEven = rate.rate / 100 / r.devaluation;
  return (
    <div className="peg-layout">
      <div className="stack">
        <div className="panel peg-signal">
          <div className="muted small">Your private estimate of the peg&apos;s strength θ</div>
          <div className="peg-signal-value num">{sp.signal.toFixed(2)}</div>
          <div>
            <span className={cx('pill', sp.sharp ? 'live' : undefined)}>{sp.sharp ? 'sharp' : 'noisy'} · noise ±{sp.sigma.toFixed(2)}</span>
          </div>
          <p className="small muted" style={{ marginBottom: 0 }}>
            θ (the peg&apos;s strength) is the share of all speculators&apos; money it takes to break the peg. Your estimate is θ plus noise, so θ is very likely between <b>{lo.toFixed(2)}</b> and <b>{hi.toFixed(2)}</b>. Everyone has a different signal; the committee knows θ.
          </p>
        </div>

        <div className="panel">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <h2 style={{ margin: 0 }}>Your attack</h2>
            <span className="muted small">{rate.locked ? `rate ${rate.rate}% this round` : `rate not set yet (last ${rate.rate}%)`}</span>
          </div>
          <div className="peg-attack-buttons">
            {r.attackSizes.map((a) => {
              const win = Math.round(a * r.capacity * (r.devaluation - rate.rate / 100));
              const lose = Math.round(a * r.capacity * (rate.rate / 100));
              return (
                <button key={a} className={cx(sp.attack === a && 'sel')} disabled={!open} onClick={() => void act({ type: 'attack', size: a })}>
                  <div className="peg-attack-size">{Math.round(a * 100)}%</div>
                  <div className="small">
                    <span className="pos">{a ? `+${money(win)}` : '$0'}</span> / <span className="neg">{a ? `−${money(lose)}` : '$0'}</span>
                  </div>
                </button>
              );
            })}
          </div>
          <p style={{ marginBottom: 0 }}>
            {sp.attack > 0 ? (
              <>
                You&apos;re attacking with <b>{Math.round(sp.attack * 100)}%</b> ({money(sp.attack * r.capacity)}).
              </>
            ) : (
              <>You&apos;re not attacking.</>
            )}{' '}
            <span className="muted small">
              It stays until you change it. Figures: if it breaks / if it holds. Attacking pays on average if P(break) &gt; {pctText(breakEven, 1)}.
            </span>
          </p>
        </div>

        <div className="panel">
          <h3>Your results</h3>
          <MyEpisodes g={g} />
        </div>
      </div>
      <div className="stack">
        <PublicBoard g={g} />
        <details className="panel">
          <summary>Rules</summary>
          <div style={{ marginTop: 8 }}>
            <RulesText rules={g.rules} />
          </div>
        </details>
      </div>
    </div>
  );
}

function CommitteeConsole({ g, act }: { g: PegPlayerView; act: (a: unknown) => Promise<Ack> }) {
  const c = g.committee!;
  const ep = g.current!;
  const r = g.rules;
  const policy = g.phase === 'policy';
  const draft = c.draft;
  const reservesNow = c.lockedPolicy ? c.lockedPolicy.reservesUsed : draft.reserves;
  const thetaEff = c.theta + reservesNow;
  const reserveSteps = Array.from({ length: Math.floor(c.reservesLeft / 0.05 + 1e-9) + 1 }, (_, i) => Math.round(i * 5) / 100);
  const rateQuick = [r.baseRate, ...[5, 8, 11, 14, 17].filter((x) => x > r.baseRate && x < r.maxRate), r.maxRate];
  const setRate = (rate: number) => void act({ type: 'draft', rate: Math.min(r.maxRate, Math.max(r.baseRate, rate)) });
  return (
    <div className="peg-layout">
      <div className="stack">
        <div className="panel peg-committee">
          <div className="muted small">Committee {ep.label} only · the true strength of the peg</div>
          <div className="peg-signal-value num">θ = {c.theta.toFixed(2)}</div>
          <div className="small">
            Reserves left <b className="num">{c.reservesLeft.toFixed(2)}</b> · with the reserves {c.lockedPolicy ? 'deployed' : 'in your draft'}, the peg breaks this round if more than <b>{pctText(thetaEff)}</b> of speculator capacity attacks.
          </div>
        </div>

        {policy ? (
          <div className="panel stack">
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <h2 style={{ margin: 0 }}>Policy for round {g.round}</h2>
              <span className="muted small">shared draft: any member can change it</span>
            </div>
            <div>
              <div className="muted small">Interest rate (attacking costs this much; break-even P(break) for attackers {pctText(draft.rate / 100 / r.devaluation)})</div>
              <div className="row" style={{ marginTop: 4 }}>
                <button onClick={() => setRate(draft.rate - 1)}>−</button>
                <span className="peg-rate num">{draft.rate}%</span>
                <button onClick={() => setRate(draft.rate + 1)}>+</button>
                {rateQuick.map((q) => (
                  <button key={q} className={cx('small', draft.rate === q && 'active')} onClick={() => setRate(q)}>
                    {q}%
                  </button>
                ))}
              </div>
            </div>
            <div>
              <div className="muted small">Reserves to deploy this round (adds to θ for this round only)</div>
              <div className="row" style={{ marginTop: 4 }}>
                {reserveSteps.map((v) => (
                  <button key={v} className={cx('small', Math.abs(draft.reserves - v) < 1e-9 && 'active')} onClick={() => void act({ type: 'draft', reserves: v })}>
                    {v.toFixed(2)}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <div className="muted small">Public statement (once per episode; the server publishes a true interval containing θ)</div>
              {ep.statement ? (
                <div className="peg-statement issued">{statementText(ep.statement)} (one statement per episode)</div>
              ) : r.statementAllowed ? (
                <div className="row" style={{ marginTop: 4 }}>
                  <button className={cx('small', draft.statement === null && 'active')} onClick={() => void act({ type: 'draft', statement: null })}>
                    No statement
                  </button>
                  {r.statementHalfWidths.map((h) => (
                    <button key={h} className={cx('small', draft.statement === h && 'active')} onClick={() => void act({ type: 'draft', statement: h })}>
                      {halfWidthLabel(h)}
                    </button>
                  ))}
                </div>
              ) : (
                <div className="muted small">Statements are off this round.</div>
              )}
            </div>
            <div className="small">
              This round costs <b>{money(c.draftCost.rate + c.draftCost.reserves)}</b> (rate {money(c.draftCost.rate)} + reserves {money(c.draftCost.reserves)}). Costs so far {money(c.costsSoFar)}.
              <br />
              Outcome: survive all rounds <span className="pos">{money(c.outcomeIf.held, true)}</span> · broken <span className="neg">{money(c.outcomeIf.broken)}</span> · devalue now{' '}
              <span className="warn">{money(c.outcomeIf.devalued)}</span>
            </div>
            <div className="row">
              <button className="primary" onClick={() => void act({ type: 'submit' })}>
                Lock in policy
              </button>
              <button
                className="danger"
                onClick={() => {
                  if (window.confirm(`Devalue now? The episode ends and your committee scores ${money(c.outcomeIf.devalued)} minus costs so far.`)) void act({ type: 'devalue' });
                }}
              >
                Devalue now
              </button>
              <span className="muted small">Otherwise the draft locks when the timer runs out.</span>
            </div>
            {c.edits.length > 0 && (
              <div className="small peg-edits">
                {c.edits
                  .slice()
                  .reverse()
                  .map((e, i) => (
                    <div key={i}>
                      <b>{e.name}</b> {e.text}
                    </div>
                  ))}
              </div>
            )}
          </div>
        ) : (
          <div className="panel">
            <h2 style={{ marginTop: 0 }}>Policy locked for round {g.round}</h2>
            {c.lockedPolicy && (
              <p>
                Rate <b>{c.lockedPolicy.rate}%</b>, reserves <b>{c.lockedPolicy.reservesUsed.toFixed(2)}</b> deployed (θ + reserves = {(c.theta + c.lockedPolicy.reservesUsed).toFixed(2)}).
              </p>
            )}
            {c.flow !== null && (
              <p>
                Live attack flow: <b className="neg">{pctText(c.flow)}</b>
              </p>
            )}
            <p className="muted small">{g.phase === 'attack' ? 'Speculators are choosing how hard to attack.' : 'Next round’s policy comes next.'}</p>
          </div>
        )}

        <div className="panel">
          <h3>Your results</h3>
          <MyEpisodes g={g} />
        </div>
      </div>
      <div className="stack">
        <PublicBoard g={g} />
        <details className="panel">
          <summary>Rules</summary>
          <div style={{ marginTop: 8 }}>
            <RulesText rules={g.rules} />
          </div>
        </details>
      </div>
    </div>
  );
}

function RevealPanel({ g }: { g: PegPlayerView }) {
  const rv = g.reveal!;
  const mine = g.myEpisodes.find((e) => e.episode === rv.index + 1);
  return (
    <div className="panel stack">
      <OutcomeBanner outcome={rv.outcome} round={rv.outcomeRound} devaluedBy={rv.devaluedBy} big />
      <div className="row" style={{ alignItems: 'flex-start', gap: 28 }}>
        <div>
          <div className="muted small">The true strength was</div>
          <div className="peg-signal-value num">θ = {thetaText(rv.theta)}</div>
          <div className="small">
            Committee {rv.label} ({rv.committee.map((m) => m.name).join(', ')}) scored <b className={pnlClass(rv.committeeScore)}>{money(rv.committeeScore)}</b>.
          </div>
          {mine && (
            <div className="small" style={{ marginTop: 6 }}>
              You ({mine.role}): <b className={pnlClass(mine.pnl)}>{money(mine.pnl)}</b>
              {mine.points !== null && mine.role === 'speculator' && <> · {pts(mine.points)} pts</>}
            </div>
          )}
        </div>
        <div>
          <div className="muted small">Everyone&apos;s signals (dots, coloured by how hard they attacked; white ring = sharp) and the true θ</div>
          <SignalStrip strip={rv.strip} theta={rv.theta!} mySignal={g.speculator?.signal ?? null} width={560} height={140} />
        </div>
        <div>
          <div className="muted small">Attack vs θ + reserves (yellow)</div>
          <PressureBars rounds={rv.rounds} totalRounds={g.roundsPerEpisode} theta={rv.theta} width={320} height={140} />
        </div>
      </div>
      <div className="muted small">Next episode starts when the timer runs out.</div>
    </div>
  );
}

function MyEpisodes({ g }: { g: PegPlayerView }) {
  return (
    <>
      <table className="small">
        <thead>
          <tr>
            <th>Episode</th>
            <th>Role</th>
            <th className="r">P&amp;L</th>
            <th className="r">Points</th>
          </tr>
        </thead>
        <tbody>
          {g.myEpisodes.map((e) => (
            <tr key={e.episode}>
              <td className="num">{e.episode}</td>
              <td>{e.role}</td>
              <td className={cx('r num', pnlClass(e.pnl))}>{e.pnl === null ? '…' : money(e.pnl)}</td>
              <td className="r num">{e.points === null ? (e.done ? '…' : 'live') : pts(e.points)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="small muted" style={{ marginTop: 6 }}>
        Speculating {money(g.totals.spec)} · committee {money(g.totals.committee)} · points so far <b className="num">{pts(g.totals.points)}</b>
        {g.totals.committeePoints !== null && ' (committee points update as other committees finish)'}
      </div>
    </>
  );
}

function Final({ g }: { g: PegPlayerView }) {
  const rows = g.final ?? [];
  const meIdx = rows.findIndex((r) => r.id === g.me);
  const rankOf = (p: number) => 1 + rows.filter((x) => x.points > p + 1e-9).length;
  return (
    <div className="peg-layout">
      <div className="panel">
        <h2>Final points</h2>
        {meIdx >= 0 && (
          <p>
            You finished <b>#{rankOf(rows[meIdx].points)}</b> of {rows.length} with <b className="num">{pts(rows[meIdx].points)}</b> points.
          </p>
        )}
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Player</th>
              <th className="r">Points</th>
              <th className="r">Speculating</th>
              <th className="r">Committee</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className={r.id === g.me ? 'me' : undefined}>
                <td className="num">{rankOf(r.points)}</td>
                <td>{r.name}</td>
                <td className="r num">{pts(r.points)}</td>
                <td className={cx('r num', pnlClass(r.spec))}>{money(r.spec)}</td>
                <td className={cx('r num', pnlClass(r.committee))}>{money(r.committee)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="stack">
        <div className="panel">
          <h3>Your episodes</h3>
          <MyEpisodes g={g} />
        </div>
        <div className="panel">
          <h3>Episodes</h3>
          <EpisodesList list={g.episodesSummary} />
        </div>
      </div>
    </div>
  );
}

export function EpisodesList({ list }: { list: PegPlayerView['episodesSummary'] }) {
  return (
    <table className="small">
      <tbody>
        {list.map((e) => (
          <tr key={e.episode}>
            <td className="num">{e.episode}</td>
            <td>
              <b>{e.label}</b> <span className="muted">{e.members.join(', ')}</span>
            </td>
            <td className={cx(e.outcome === 'broken' && 'neg', e.outcome === 'held' && 'pos', e.outcome === 'devalued' && 'warn')}>
              {e.status === 'upcoming' ? 'upcoming' : e.status === 'live' ? 'live' : e.outcome}
              {e.theta !== null && <span className="muted"> · θ {e.theta.toFixed(2)}</span>}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
