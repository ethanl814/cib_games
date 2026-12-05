import { useState } from 'react';
import type { Ack } from '../../../../shared/types';
import { Countdown } from '../../components/common';
import { cx, money, pnlClass } from '../../util';
import { type CartelHostView, Heatmap, Sparkline } from './common';

type HostCmd = (cmd: string, args?: unknown) => Promise<Ack>;

const DEMAND_NAME: Record<number, string> = { 0.5: 'slow', 1: 'normal', 1.5: 'busy' };

export function CartelHost({ g, cmd, connected }: { g: CartelHostView; cmd: HostCmd; connected: Record<string, boolean> }) {
  const [secs, setSecs] = useState(String(g.settings.periodSeconds));
  const live = g.status !== 'finished';
  const idx = Math.min(g.period, g.totalPeriods) - 1;
  return (
    <div className="stack">
      <div className="panel row">
        <div>
          <div className="muted small">Period</div>
          <div className="num" style={{ fontSize: '1.4rem', fontWeight: 700 }}>
            {live ? g.period : g.resolved} / {g.totalPeriods} <span className="muted small">(players {g.settings.showPeriodCount ? 'see the length' : 'don’t see the length'})</span>
          </div>
        </div>
        {live && (
          <div>
            <div className="muted small">Closes in</div>
            <Countdown endsAt={g.periodEndsAt} pausedMs={g.pausedRemainingMs} />
          </div>
        )}
        {live && (
          <div>
            <div className="muted small">Hidden market now</div>
            <div>
              demand <b>{DEMAND_NAME[g.market.demand[idx]] ?? g.market.demand[idx]}</b>
              {g.market.news[idx] && <b className="warn"> · ⚡ news</b>}
            </div>
          </div>
        )}
        <div style={{ flex: 1 }} />
        {live && (
          <>
            <button onClick={() => cmd('round.game', { cmd: 'advance' })} title="Resolve the current period immediately">
              Next period now ⏭
            </button>
            <span className="row" style={{ gap: 6 }}>
              <input type="number" value={secs} min={3} max={120} style={{ width: 70 }} onChange={(e) => setSecs(e.target.value)} />
              <button onClick={() => cmd('round.game', { cmd: 'setPeriodSeconds', args: { seconds: Number(secs) } })}>Set sec/period</button>
            </span>
          </>
        )}
      </div>

      <div className="grid2">
        <div className="panel">
          <h3>Room spread index</h3>
          <Sparkline points={g.roomSpread} max={g.settings.maxWidth} width={420} height={80} />
        </div>
        <div className="panel events" style={{ maxHeight: 180, overflowY: 'auto' }}>
          <h3>Events</h3>
          {g.events.length === 0 && <div className="muted small">None yet.</div>}
          {g.events
            .slice()
            .reverse()
            .map((e) => (
              <div key={e.id} className={cx('ev', e.kind)}>
                <span className="muted num">P{e.period}</span> {e.scope !== 'all' && <span className="muted">[group only]</span>} {e.text}
              </div>
            ))}
        </div>
      </div>

      {g.groups.map((grp) => (
        <div key={grp.label} className="panel">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <h2 style={{ margin: 0 }}>Group {grp.label}</h2>
            <span className="muted small">
              evidence (avg best quote): <b className={grp.evidence !== null && grp.evidence >= g.settings.evidenceThreshold ? 'neg' : undefined}>{grp.evidence === null ? 'n/a' : grp.evidence.toFixed(2)}</b> (threshold{' '}
              {g.settings.evidenceThreshold}) · convictions {grp.convictions}
            </span>
          </div>
          <table style={{ marginTop: 8 }}>
            <thead>
              <tr>
                <th>Player</th>
                <th className="r">Live quote</th>
                <th className="r">Net P&amp;L</th>
                <th className="r">Fines</th>
                <th className="r">Rewards</th>
                <th className="r">Fine exposure</th>
              </tr>
            </thead>
            <tbody>
              {grp.members.map((m) => (
                <tr key={m.id}>
                  <td>
                    <span className={cx('dot', connected[m.id] ? 'on' : 'off')} />
                    {m.name}
                  </td>
                  <td className="r num">{grp.quotes[m.id]}</td>
                  <td className={cx('r num', pnlClass(m.pnl))}>{money(m.pnl)}</td>
                  <td className="r num">{m.fines ? money(-m.fines) : '–'}</td>
                  <td className="r num">{m.rewards ? money(m.rewards) : '–'}</td>
                  <td className="r num">{money(grp.tally[m.id] * g.settings.fineMultiple)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div style={{ marginTop: 10 }}>
            <Heatmap members={grp.members} periods={grp.periods} maxWidth={g.settings.maxWidth} showDemand />
          </div>
          {grp.chat.length > 0 && (
            <details style={{ marginTop: 8 }}>
              <summary>Chat ({grp.chat.length})</summary>
              <div className="small" style={{ maxHeight: 200, overflowY: 'auto', marginTop: 6 }}>
                {grp.chat.map((m) => (
                  <div key={m.id}>
                    <b>{m.name}</b> <span className="muted">P{m.period}</span> {m.text}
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
