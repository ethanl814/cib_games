import type { hostView, playerView, screenView } from '../../../../server/games/cartel/engine';
import { cx, widthColor } from '../../util';

export type CartelPlayerView = NonNullable<ReturnType<typeof playerView>>;
export type CartelScreenView = ReturnType<typeof screenView>;
export type CartelHostView = ReturnType<typeof hostView>;
export type CartelRules = CartelPlayerView['rules'];

interface HeatPeriod {
  period: number;
  widths: Record<string, number>;
  wMin: number;
  news: boolean;
  demand?: number;
  audit?: { convicted: boolean } | null;
}

const DEMAND_LABEL: Record<number, string> = { 0.5: 'S', 1: 'N', 1.5: 'B' };

/**
 * Members x periods grid of quote widths. A white outline marks a quote that was the tightest
 * while someone else in the group was wider: that player took the flow.
 */
export function Heatmap({
  members,
  periods,
  maxWidth,
  me,
  showDemand = false,
  showNews = true,
}: {
  members: { id: string; name: string }[];
  periods: HeatPeriod[];
  maxWidth: number;
  me?: string;
  showDemand?: boolean;
  showNews?: boolean;
}) {
  if (periods.length === 0) return <p className="muted small">No periods played yet.</p>;
  return (
    <div className="scroll">
      <table className="heat">
        <thead>
          <tr>
            <th />
            {periods.map((p) => (
              <th key={p.period} className="muted">
                {p.period}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {members.map((m) => (
            <tr key={m.id}>
              <td className={cx('name', m.id === me && 'pos')}>{m.name}</td>
              {periods.map((p) => {
                const w = p.widths[m.id];
                const allSame = members.every((x) => p.widths[x.id] === p.wMin);
                const lead = w === p.wMin && !allSame;
                return (
                  <td key={p.period} className={cx('cell', lead && 'lead')} style={{ background: widthColor(w, maxWidth) }} title={`${m.name}: ${w} ticks in period ${p.period}`}>
                    {w}
                  </td>
                );
              })}
            </tr>
          ))}
          {showNews && (
            <tr>
              <td className="name muted small">news / audit</td>
              {periods.map((p) => (
                <td key={p.period} className="marker" title={p.audit ? (p.audit.convicted ? 'Audit: convicted' : 'Audit: clean') : undefined}>
                  {p.news && <span className="mark news-mark">N</span>}
                  {p.audit ? p.audit.convicted ? <span className="mark fine-mark">F</span> : <span className="mark">A</span> : null}
                </td>
              ))}
            </tr>
          )}
          {showDemand && (
            <tr>
              <td className="name muted small">demand</td>
              {periods.map((p) => (
                <td key={p.period} className="marker muted" title="S = slow, N = normal, B = busy">
                  {p.demand !== undefined ? DEMAND_LABEL[p.demand] ?? p.demand : ''}
                </td>
              ))}
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

export function Sparkline({ points, max, width = 320, height = 70 }: { points: { period: number; avgBest: number }[]; max: number; width?: number; height?: number }) {
  if (points.length < 1) return <p className="muted small">Waiting for the first period.</p>;
  const n = Math.max(points.length - 1, 1);
  const x = (i: number) => 4 + (i / n) * (width - 8);
  const y = (v: number) => height - 4 - ((v - 1) / Math.max(max - 1, 1)) * (height - 8);
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.avgBest).toFixed(1)}`).join(' ');
  const last = points[points.length - 1];
  return (
    <svg className="sparkline" width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
      <line x1={0} x2={width} y1={y(1)} y2={y(1)} stroke="#2b2f35" strokeDasharray="4 4" />
      <path d={d} fill="none" stroke="#46b98a" strokeWidth={2.5} />
      <circle cx={x(points.length - 1)} cy={y(last.avgBest)} r={4} fill="#46b98a" />
    </svg>
  );
}

/** Plain-English rules for the settings in force this round. */
export function RulesText({ rules, totalPeriods }: { rules: CartelRules; totalPeriods: number | null }) {
  const t = rules.tickValue;
  return (
    <ul className="small" style={{ paddingLeft: 18, margin: 0 }}>
      <li>
        You make a market in one stock whose fair value is <b>$100.00</b> and never moves. A width of 4 means you buy at $99.60 and sell at $100.40 (1 tick = 10¢).
      </li>
      <li>
        Each period, set how wide you quote: <b>1–{rules.maxWidth} ticks</b> from fair value. Your quote stays until you change it.
      </li>
      <li>
        Every customer order goes to whoever in your group quotes <b>tightest</b> (ties split at random). Each fill earns your width × ${t}.
      </li>
      <li>Customers are price-sensitive: the wider the group&apos;s best quote, the fewer orders arrive. Order flow is random, and the hidden market can go slow or busy.</li>
      {rules.newsProb > 0 && (
        <li>
          <b>News</b> brings informed traders. Each informed fill loses ({rules.jumpTicks} − your width) ticks; quotes of {rules.jumpTicks}+ ticks don&apos;t get hit.{' '}
          {rules.newsVisibility === 'before' ? 'News is announced at the start of the period.' : rules.newsVisibility === 'after' ? 'News is revealed after the period.' : 'News is never announced; watch your adverse fills.'}
        </li>
      )}
      <li>{rules.showRivalQuotes ? 'Practice: you can see your rivals’ quotes.' : 'You only see your own fills, never your rivals’ quotes.'}</li>
      {rules.showGroupVolume && <li>You also see the group’s total volume each period.</li>}
      <li>{totalPeriods ? `The round lasts ${totalPeriods} periods.` : 'The round ends at a random period you won’t know in advance.'}</li>
      {(rules.auditProb > 0 || rules.leniency) && (
        <li>
          <b>Regulator:</b> {rules.auditProb > 0 ? `each period there is a ${Math.round(rules.auditProb * 100)}% chance your group is audited. ` : ''}
          If your group&apos;s best quote averaged ≥ {rules.evidenceThreshold} ticks over the last {rules.evidenceWindow} non-news periods, everyone is fined {rules.fineMultiple}× their excess profit (profit above a 1-tick margin).
          {rules.leniency && ` Leniency: the first to press Report is immune and receives ${Math.round(rules.rewardShare * 100)}% of the fines. A report without enough evidence costs $${rules.falseReportPenalty}.`}
        </li>
      )}
      <li>Your score is your net P&amp;L. Talk to anyone, about anything.</li>
    </ul>
  );
}
