import { Countdown } from '../../components/common';
import { cx, money, pnlClass, pts } from '../../util';
import { OutcomeBanner, type PegScreenView, PressureBars, SignalStrip, phaseLabel, statementText, thetaText } from './common';

export function PegScreen({ g, label, practice }: { g: PegScreenView; label: string; practice: boolean }) {
  const finished = g.status === 'finished';
  return (
    <>
      <div className="row" style={{ alignItems: 'flex-end' }}>
        <div>
          <div className="title">
            The <span>Peg</span>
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
                Episode {g.episode}/{g.totalEpisodes}
              </div>
              <div className="num big-clock">
                R{g.round}
                <span className="muted" style={{ fontSize: '0.5em' }}>
                  /{g.roundsPerEpisode}
                </span>
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div className="muted">{g.status === 'paused' ? 'Paused' : phaseLabel(g.phase, 'screen')}</div>
              <Countdown endsAt={g.phaseEndsAt} pausedMs={g.pausedRemainingMs} className="big-clock" />
            </div>
          </>
        ) : (
          <div className="title">Final points</div>
        )}
      </div>

      {finished ? (
        <Final g={g} />
      ) : g.reveal ? (
        <Reveal g={g} />
      ) : g.current ? (
        <Live g={g} />
      ) : null}
    </>
  );
}

function Live({ g }: { g: PegScreenView }) {
  const ep = g.current!;
  const rate = g.currentRate!;
  return (
    <div className="screen-fill" style={{ display: 'grid', gridTemplateColumns: '1.7fr 1fr', gap: 24 }}>
      <div className="stack">
        <div className="row" style={{ alignItems: 'stretch', gap: 16 }}>
          <div style={{ flex: 1 }}>
            <OutcomeBanner outcome={ep.outcome ?? (ep.rounds.some((x) => x.broke) ? 'broken' : null)} round={ep.outcomeRound ?? ep.rounds.find((x) => x.broke)?.round} devaluedBy={ep.devaluedBy} big />
          </div>
          <div className={cx('peg-phase-big', `peg-phase-${g.phase}`)}>{phaseLabel(g.phase, 'screen')}</div>
        </div>
        <div className="peg-screen-tiles">
          <div className="stat">
            <div className="label">Interest rate {rate.locked ? '' : '(last round)'}</div>
            <div className="value">{rate.rate}%</div>
          </div>
          <div className="stat">
            <div className="label">Reserves left</div>
            <div className="value">{ep.reservesLeft === null ? 'secret' : ep.reservesLeft.toFixed(2)}</div>
          </div>
          <div className="stat">
            <div className="label">Peg strength θ</div>
            <div className="value">?</div>
          </div>
        </div>
        <div className={cx('peg-statement', 'big', ep.statement && 'issued')}>{statementText(ep.statement)}</div>
        <div className="panel">
          <h3>Attack pressure each round (share of all speculator capacity)</h3>
          <PressureBars rounds={ep.rounds} totalRounds={g.roundsPerEpisode} width={1080} height={330} font={20} maxBar={170} />
        </div>
      </div>
      <div className="stack">
        <div className="panel">
          <h3>Central bank: Committee {ep.label}</h3>
          <div style={{ fontSize: '1.4rem', fontWeight: 700 }}>{ep.committee.map((m) => m.name).join(' · ')}</div>
          <div className="muted small">{ep.speculatorCount} speculators against them</div>
        </div>
        <div className="panel peg-howto">
          <h3>How it works</h3>
          <ul style={{ margin: 0, paddingLeft: 24 }}>
            <li>The peg breaks if total attack &gt; θ + reserves. Only the committee knows θ.</li>
            <li>Speculators each hold a noisy private estimate of the strength θ.</li>
            <li>
              Break: attackers earn {Math.round(g.rules.devaluation * 100)}% minus the rate. Hold: they pay the rate.
            </li>
          </ul>
        </div>
        <div className="panel">
          <h3>Episodes</h3>
          <EpisodeRows g={g} />
        </div>
      </div>
    </div>
  );
}

function Reveal({ g }: { g: PegScreenView }) {
  const rv = g.reveal!;
  return (
    <div className="screen-fill stack">
      <OutcomeBanner outcome={rv.outcome} round={rv.outcomeRound} devaluedBy={rv.devaluedBy} big />
      <div style={{ display: 'grid', gridTemplateColumns: '1.5fr 1fr', gap: 24 }}>
        <div className="panel">
          <h3>Everyone&apos;s signals vs the truth</h3>
          <div className="muted small">Each dot is a speculator&apos;s private signal, coloured by how hard they attacked (grey = never, red = all in). White ring = sharp signal.</div>
          <SignalStrip strip={rv.strip} theta={rv.theta!} width={1040} height={260} font={18} dot={10} />
        </div>
        <div className="panel">
          <div className="muted">The true strength was</div>
          <div className="peg-reveal-theta num">θ = {thetaText(rv.theta)}</div>
          <div>
            Committee {rv.label}: {rv.committee.map((m) => m.name).join(', ')}
          </div>
          <div style={{ fontSize: '1.4rem' }}>
            Score <b className={pnlClass(rv.committeeScore)}>{money(rv.committeeScore)}</b>
          </div>
          {rv.statement && <div className="small muted">They said: {statementText(rv.statement)}</div>}
        </div>
      </div>
      <div className="panel">
        <h3>Attack each round vs θ + reserves (yellow line)</h3>
        <PressureBars rounds={rv.rounds} totalRounds={g.roundsPerEpisode} theta={rv.theta} width={1780} height={300} font={20} maxBar={200} />
      </div>
    </div>
  );
}

function EpisodeRows({ g }: { g: PegScreenView }) {
  return (
    <table className="small">
      <tbody>
        {g.episodesSummary.map((e) => (
          <tr key={e.episode} className={e.status === 'live' ? 'me' : undefined}>
            <td className="num">{e.episode}</td>
            <td>
              <b>{e.label}</b> <span className="muted">{e.members.join(', ')}</span>
            </td>
            <td className={cx(e.outcome === 'broken' && 'neg', e.outcome === 'held' && 'pos', e.outcome === 'devalued' && 'warn')}>
              {e.status === 'upcoming' ? '' : e.status === 'live' ? 'live' : e.outcome}
              {e.theta !== null && <span className="muted"> θ {e.theta.toFixed(2)}</span>}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Final({ g }: { g: PegScreenView }) {
  const rows = g.final ?? [];
  return (
    <div className="screen-fill" style={{ display: 'grid', gridTemplateColumns: '1.5fr 1fr', gap: 24 }}>
      <div className="panel" style={{ overflow: 'hidden' }}>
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
            {rows.slice(0, 16).map((r) => (
              <tr key={r.id}>
                <td className="num muted">{1 + rows.filter((x) => x.points > r.points + 1e-9).length}</td>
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
      <div className="panel">
        <h3>Episodes</h3>
        <EpisodeRows g={g} />
      </div>
    </div>
  );
}
