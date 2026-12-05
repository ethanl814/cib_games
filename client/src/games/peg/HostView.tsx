import { useState } from 'react';
import type { Ack } from '../../../../shared/types';
import { Countdown } from '../../components/common';
import { cx, money, pnlClass, pts } from '../../util';
import { type PegHostView, PressureBars, halfWidthLabel, pctText, statementText } from './common';

type HostCmd = (cmd: string, args?: unknown) => Promise<Ack>;

export function PegHost({ g, cmd, connected }: { g: PegHostView; cmd: HostCmd; connected: Record<string, boolean> }) {
  const [phase, setPhase] = useState('policy');
  const [secs, setSecs] = useState('25');
  const live = g.status !== 'finished';
  const ep = g.episodes.find((e) => e.live) ?? g.episodes[g.episodes.length - 1];
  return (
    <div className="stack">
      <div className="panel row">
        <div>
          <div className="muted small">Episode · round · phase</div>
          <div className="num" style={{ fontSize: '1.3rem', fontWeight: 700 }}>
            {g.episode}/{g.totalEpisodes} · R{g.round}/{g.roundsPerEpisode} · {live ? g.phase : 'finished'}
          </div>
        </div>
        {live && (
          <div>
            <div className="muted small">Ends in</div>
            <Countdown endsAt={g.phaseEndsAt} pausedMs={g.pausedRemainingMs} />
          </div>
        )}
        {ep && (
          <div>
            <div className="muted small">Hidden θ (episode {ep.index + 1})</div>
            <div className="num warn" style={{ fontSize: '1.3rem', fontWeight: 700 }}>
              {ep.theta.toFixed(2)}
            </div>
          </div>
        )}
        <div style={{ flex: 1 }} />
        {live && (
          <>
            <button onClick={() => cmd('round.game', { cmd: 'advance' })} title="End the current phase now">
              Next phase now ⏭
            </button>
            <span className="row" style={{ gap: 6 }}>
              <select value={phase} onChange={(e) => setPhase(e.target.value)}>
                <option value="policy">policy</option>
                <option value="attack">attack</option>
                <option value="result">result</option>
                <option value="reveal">reveal</option>
              </select>
              <input type="number" value={secs} min={2} max={300} style={{ width: 70 }} onChange={(e) => setSecs(e.target.value)} />
              <button onClick={() => cmd('round.game', { cmd: 'setSeconds', args: { phase, seconds: Number(secs) } })}>Set seconds</button>
            </span>
          </>
        )}
      </div>

      {ep && (
        <div className="panel">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <h2 style={{ margin: 0 }}>
              Episode {ep.index + 1}: Committee {ep.label}
            </h2>
            <span className="small">
              {ep.outcome ? (
                <b className={cx(ep.outcome === 'broken' && 'neg', ep.outcome === 'held' && 'pos', ep.outcome === 'devalued' && 'warn')}>{ep.outcome}</b>
              ) : (
                'live'
              )}{' '}
              · reserves left {ep.reservesLeft.toFixed(2)} · committee costs {money(ep.committeeCosts)}
              {ep.committeeScore !== null && (
                <>
                  {' '}
                  · score <b className={pnlClass(ep.committeeScore)}>{money(ep.committeeScore)}</b>
                </>
              )}
            </span>
          </div>
          <div className="grid2" style={{ marginTop: 10 }}>
            <div>
              <h3>Committee</h3>
              <div>
                {ep.committee.map((m) => (
                  <span key={m.id} style={{ marginRight: 12 }}>
                    <span className={cx('dot', connected[m.id] ? 'on' : 'off')} />
                    {m.name}
                  </span>
                ))}
              </div>
              <div className="small" style={{ marginTop: 6 }}>
                Draft: rate <b>{ep.draft.rate}%</b>, reserves <b>{ep.draft.reserves.toFixed(2)}</b>, statement <b>{ep.draft.statement === null ? 'none' : halfWidthLabel(ep.draft.statement)}</b>
                {ep.lockedBy && <span className="muted"> · last locked by {ep.lockedBy}</span>}
              </div>
              <div className="small muted">📣 {statementText(ep.statement)}</div>
              {ep.edits.length > 0 && (
                <div className="small peg-edits" style={{ marginTop: 6 }}>
                  {ep.edits
                    .slice()
                    .reverse()
                    .map((e, i) => (
                      <div key={i}>
                        <b>{e.name}</b> {e.text}
                      </div>
                    ))}
                </div>
              )}
              <div style={{ marginTop: 10 }}>
                <PressureBars rounds={ep.rounds} totalRounds={g.roundsPerEpisode} theta={ep.theta} width={440} height={140} />
              </div>
              <table className="small" style={{ marginTop: 6 }}>
                <thead>
                  <tr>
                    <th>R</th>
                    <th className="r">Rate</th>
                    <th className="r">Res.</th>
                    <th className="r">θ+res</th>
                    <th className="r">A</th>
                    <th>Result</th>
                    <th className="r">Cost</th>
                  </tr>
                </thead>
                <tbody>
                  {ep.roundsFull.map((r) => (
                    <tr key={r.round}>
                      <td className="num">{r.round}</td>
                      <td className="r num">{r.rate}%</td>
                      <td className="r num">{r.reservesUsed.toFixed(2)}</td>
                      <td className="r num">{r.thetaEff.toFixed(2)}</td>
                      <td className="r num">{ep.rounds.find((x) => x.round === r.round)?.A === null ? '…' : pctText(r.A)}</td>
                      <td className={cx(r.broke && 'neg')}>{ep.rounds.find((x) => x.round === r.round)?.broke === null ? 'pending' : r.broke ? 'BROKEN' : 'held'}</td>
                      <td className="r num">{money(r.rateCost + r.reserveCost)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div>
              <h3>Speculators ({ep.speculators.length})</h3>
              <div className="scroll" style={{ maxHeight: 360 }}>
                <table className="small">
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th className="r">Signal</th>
                      <th className="r">Attack</th>
                      <th className="r">P&amp;L</th>
                      <th className="r">Pts</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ep.speculators
                      .slice()
                      .sort((a, b) => a.signal - b.signal)
                      .map((s) => (
                        <tr key={s.id}>
                          <td>
                            <span className={cx('dot', connected[s.id] ? 'on' : 'off')} />
                            {s.name}
                          </td>
                          <td className="r num">
                            {s.signal.toFixed(2)} <span className="muted">{s.sharp ? 'sharp' : ''}</span>
                          </td>
                          <td className="r num">{Math.round(s.attack * 100)}%</td>
                          <td className={cx('r num', pnlClass(s.pnl))}>{money(s.pnl)}</td>
                          <td className="r num">{s.points === null ? '' : pts(s.points)}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="grid2">
        <div className="panel">
          <h3>Episodes</h3>
          <table className="small">
            <thead>
              <tr>
                <th>#</th>
                <th>Committee</th>
                <th>Outcome</th>
                <th className="r">θ</th>
              </tr>
            </thead>
            <tbody>
              {g.episodesSummary.map((e) => {
                const full = g.episodes.find((x) => x.index === e.episode - 1);
                return (
                  <tr key={e.episode}>
                    <td className="num">{e.episode}</td>
                    <td>
                      <b>{e.label}</b> <span className="muted">{e.members.join(', ')}</span>
                    </td>
                    <td>
                      {e.status === 'upcoming' ? 'upcoming' : e.status === 'live' ? 'live' : e.outcome}
                      {full?.committeeScore !== null && full?.committeeScore !== undefined && <span className={pnlClass(full.committeeScore)}> {money(full.committeeScore)}</span>}
                    </td>
                    <td className="r num">{full ? full.theta.toFixed(2) : ''}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="panel">
          <h3>Points so far</h3>
          <div className="scroll" style={{ maxHeight: 260 }}>
            <table className="small">
              <tbody>
                {g.leaderboard.map((r, i) => (
                  <tr key={r.id}>
                    <td className="num">{i + 1}</td>
                    <td>{r.name}</td>
                    <td className="r num">
                      <b>{pts(r.points)}</b>
                    </td>
                    <td className={cx('r num', pnlClass(r.spec))}>{money(r.spec)}</td>
                    <td className={cx('r num', pnlClass(r.committee))}>{money(r.committee)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
