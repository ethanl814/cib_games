import { Countdown } from '../../components/common';
import { cx, money, pnlClass } from '../../util';
import { type CartelScreenView, Heatmap, Sparkline } from './common';

export function CartelScreen({ g, label, practice }: { g: CartelScreenView; label: string; practice: boolean }) {
  const finished = g.status === 'finished';
  return (
    <>
      <div className="row" style={{ alignItems: 'flex-end' }}>
        <div>
          <div className="title">
            Spread <span>Cartel</span>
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
              <div className="muted">{g.status === 'paused' ? 'Paused' : 'Period'}</div>
              <div className="num big-clock">
                {g.period}
                <span className="muted" style={{ fontSize: '0.5em' }}>
                  {g.totalPeriods ? ` / ${g.totalPeriods}` : ' / ?'}
                </span>
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div className="muted">Quotes close in</div>
              <Countdown endsAt={g.periodEndsAt} pausedMs={g.pausedRemainingMs} className="big-clock" />
            </div>
          </>
        ) : (
          <div className="title">Round over · {g.resolved} periods</div>
        )}
      </div>

      {g.newsNow && <div className="news">News is out: informed traders are active this period.</div>}

      {!finished ? (
        <div className="screen-fill" style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 24 }}>
          <div className="stack">
            <div className="groups" style={{ alignContent: 'start' }}>
              {g.groups.map((grp) => (
                <div key={grp.label} className="g">
                  <div className="label">Group {grp.label}</div>
                  <div>{grp.members.join(' · ')}</div>
                </div>
              ))}
            </div>
            <div className="panel howto">
              <h3>How it works</h3>
              <ul style={{ margin: 0, paddingLeft: 26 }}>
                <li>
                  You make a market in one stock, fair value <b>$100.00</b>. Each period, pick how far from it to quote: <b>1–{g.rules.maxWidth} ticks</b> of 10¢. You earn your width × ${g.rules.tickValue} per customer.
                </li>
                <li>
                  Every customer order goes to the <b>tightest</b> quote in your group. Wider quotes also mean fewer customers.
                </li>
                <li>{g.rules.showRivalQuotes ? 'Practice round: you can see your rivals\u2019 quotes.' : 'You see only your own fills, never your rivals\u2019 quotes.'}</li>
                {g.rules.newsProb > 0 && <li>News brings informed traders: tight quotes get run over.</li>}
                {g.rules.leniency && <li>A regulator is watching. First to report the cartel walks away with immunity and a reward.</li>}
              </ul>
            </div>
          </div>
          <div className="stack">
            <div className="panel">
              <h3>Room spread index</h3>
              <div className="muted small">Average best quote customers got, across all groups (1 = competitive)</div>
              <Sparkline points={g.roomSpread} max={g.rules.maxWidth} width={520} height={300} />
              {g.roomSpread.length > 0 && <div className="num" style={{ fontSize: '1.6rem', fontWeight: 700 }}>{g.roomSpread.at(-1)!.avgBest.toFixed(2)} ticks</div>}
            </div>
            <div className="panel events">
              <h3>Announcements</h3>
              {g.events.length === 0 && <div className="muted small">Nothing yet.</div>}
              {g.events
                .slice()
                .reverse()
                .slice(0, 6)
                .map((e) => (
                  <div key={e.id} className={cx('ev', e.kind)}>
                    <span className="muted num">P{e.period}</span> {e.text}
                  </div>
                ))}
            </div>
          </div>
        </div>
      ) : (
        g.reveal && (
          <div className="screen-fill" style={{ display: 'grid', gridTemplateColumns: '2.2fr 1fr', gap: 24 }}>
            <div className="groups" style={{ alignContent: 'start', gridTemplateColumns: g.reveal.groups.length > 1 ? '1fr 1fr' : '1fr' }}>
              {g.reveal.groups.map((grp) => (
                <div key={grp.label} className="g">
                  <div className="label" style={{ fontSize: '1.1rem' }}>
                    Group {grp.label}
                    {grp.convictions > 0 && <span className="neg"> · convicted ×{grp.convictions}</span>}
                  </div>
                  <Heatmap members={grp.members} periods={grp.periods} maxWidth={g.rules.maxWidth} />
                </div>
              ))}
            </div>
            <div className="panel" style={{ overflow: 'hidden' }}>
              <h3>Round results</h3>
              <table>
                <tbody>
                  {g.reveal.leaderboard.slice(0, 16).map((r, i) => (
                    <tr key={r.id}>
                      <td className="num muted">{i + 1}</td>
                      <td>
                        {r.name} <span className="muted small">({r.group})</span>
                      </td>
                      <td className={cx('r num', pnlClass(r.pnl))}>{money(r.pnl)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      )}
    </>
  );
}
