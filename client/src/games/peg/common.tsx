import type { hostView, playerView, screenView } from '../../../../server/games/peg/engine';
import { cx, money } from '../../util';

export type PegPlayerView = NonNullable<ReturnType<typeof playerView>>;
export type PegScreenView = ReturnType<typeof screenView>;
export type PegHostView = ReturnType<typeof hostView>;
export type PegRules = PegPlayerView['rules'];
export type PegPublicEpisode = NonNullable<PegPlayerView['current']>;
export type PegReveal = NonNullable<PegPlayerView['reveal']>;

export const pctText = (x: number | null | undefined, digits = 0) => (x === null || x === undefined ? '–' : `${(100 * x).toFixed(digits)}%`);
export const thetaText = (x: number | null | undefined) => (x === null || x === undefined ? '?' : x.toFixed(2));
export const statementText = (s: { halfWidth: number; lo: number; hi: number } | null) =>
  !s ? 'No statement yet' : s.halfWidth === 0 ? `Committee says: strength θ = ${s.lo.toFixed(2)} exactly` : `Committee says: strength θ is between ${s.lo.toFixed(2)} and ${s.hi.toFixed(2)}`;
export const halfWidthLabel = (h: number) => (h === 0 ? 'Exact θ' : `±${h.toFixed(2)}`);

export function phaseLabel(phase: string, role: 'committee' | 'speculator' | 'none' | 'screen'): string {
  if (phase === 'policy') return role === 'committee' ? 'Set this round’s policy' : 'Committee is setting policy';
  if (phase === 'attack') return role === 'committee' ? 'Speculators are deciding' : 'Attack window open';
  if (phase === 'result') return 'Result';
  return 'Episode over';
}

export function OutcomeBanner({ outcome, round, devaluedBy, big = false }: { outcome: string | null; round?: number | null; devaluedBy?: string | null; big?: boolean }) {
  if (!outcome) return <div className={cx('peg-banner', 'holding', big && 'big')}>PEG HOLDING</div>;
  if (outcome === 'broken') return <div className={cx('peg-banner', 'broken', big && 'big')}>PEG BROKEN{round ? ` in round ${round}` : ''}</div>;
  if (outcome === 'devalued')
    return (
      <div className={cx('peg-banner', 'devalued', big && 'big')}>
        DEVALUED{devaluedBy ? ` by ${devaluedBy}` : ''}
        {round ? ` in round ${round}` : ''}
      </div>
    );
  return <div className={cx('peg-banner', 'held', big && 'big')}>PEG HELD all {round ?? ''} rounds</div>;
}

/** Bar per round: total attack A as a share of speculator capacity; θ (and θ + reserves) once known. Scales to `width`. */
export function PressureBars({
  rounds,
  totalRounds,
  theta = null,
  width = 340,
  height = 150,
  font = 11,
  maxBar = 120,
}: {
  rounds: { round: number; A: number | null; broke: boolean | null; reservesUsed: number | null; rate: number }[];
  totalRounds: number;
  theta?: number | null;
  width?: number;
  height?: number;
  font?: number;
  maxBar?: number;
}) {
  const left = Math.round(font * 3.6) + 6; // room for "100%"
  const slot = (width - left - 6) / Math.max(1, totalRounds);
  const barWidth = Math.min(maxBar, slot * 0.7);
  const y = (v: number) => height - font * 1.7 - v * (height - font * 3);
  return (
    <svg className="peg-bars" width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
      {[0, 0.5, 1].map((t) => (
        <g key={t}>
          <line x1={left - 4} x2={width} y1={y(t)} y2={y(t)} stroke="#2b2f35" strokeDasharray={t === 0 ? undefined : '3 4'} />
          <text x={left - 8} y={y(t) + font * 0.35} textAnchor="end" fontSize={font} fill="#9198a1">
            {t * 100}%
          </text>
        </g>
      ))}
      {Array.from({ length: totalRounds }, (_, i) => {
        const r = rounds.find((q) => q.round === i + 1);
        const x = left + i * slot + (slot - barWidth) / 2;
        const a = r?.A ?? null;
        return (
          <g key={i}>
            {a !== null && <rect x={x} y={y(a)} width={barWidth} height={Math.max(1, y(0) - y(a))} rx={4} fill={r!.broke ? '#d9534b' : '#5aa9d6'} opacity={0.9} />}
            {a === null && r && <rect x={x} y={y(0.02)} width={barWidth} height={y(0) - y(0.02)} rx={3} fill="#3a3f46" />}
            {theta !== null && r && (
              <line x1={x - 4} x2={x + barWidth + 4} y1={y(theta + (r.reservesUsed ?? 0))} y2={y(theta + (r.reservesUsed ?? 0))} stroke="#d9a441" strokeWidth={Math.max(2.5, font / 5)} />
            )}
            <text x={x + barWidth / 2} y={height - font * 0.4} textAnchor="middle" fontSize={font} fill="#9198a1">
              {r ? `R${i + 1} · ${r.rate}%` : `R${i + 1}`}
            </text>
            {a !== null && (
              <text x={x + barWidth / 2} y={y(a) - font * 0.45} textAnchor="middle" fontSize={font * 1.1} fontWeight={700} fill="#e7e8ea">
                {Math.round(a * 100)}%
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

/** Anonymous end-of-episode picture: every speculator's signal, coloured by how hard they attacked; θ marked. */
/** Colour for an average attack size: grey (never) through yellow to red (all in). */
export function attackColor(a: number): string {
  if (a <= 0.001) return '#6b7280';
  return `hsl(${Math.round(55 - 55 * a)} 92% ${Math.round(62 - 12 * a)}%)`;
}

export function SignalStrip({
  strip,
  theta,
  mySignal = null,
  width = 520,
  height = 120,
  font = 11,
  dot = 5,
}: {
  strip: PegReveal['strip'];
  theta: number;
  mySignal?: number | null;
  width?: number;
  height?: number;
  font?: number;
  dot?: number;
}) {
  const pad = Math.max(16, Math.round(font * 1.8));
  const x = (v: number) => pad + Math.min(1, Math.max(0, v)) * (width - 2 * pad);
  const axisY = height - font * 3.7; // below the axis: tick labels, then a row for the legend
  const mid = (font * 1.6 + axisY) / 2;
  const step = dot * 2.3;
  // stack dots that land close together: levels 0, above, below, further above, ...
  const placed: { cx: number; level: number; cy: number; s: (typeof strip)[number] }[] = [];
  for (const s of strip) {
    const cx = x(s.x);
    let level = 0;
    while (placed.some((p) => p.level === level && Math.abs(p.cx - cx) < step)) level++;
    const off = level === 0 ? 0 : (level % 2 ? -1 : 1) * Math.ceil(level / 2) * step;
    placed.push({ cx, level, cy: mid + off, s });
  }
  const legend = [0, 0.25, 0.5, 0.75, 1];
  return (
    <svg className="peg-strip" width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
      <line x1={pad} x2={width - pad} y1={axisY} y2={axisY} stroke="#3a3f46" />
      {[0, 0.25, 0.5, 0.75, 1].map((t) => (
        <text key={t} x={x(t)} y={axisY + font * 1.2} textAnchor="middle" fontSize={font} fill="#9198a1">
          {t.toFixed(2)}
        </text>
      ))}
      <line x1={x(theta)} x2={x(theta)} y1={font * 1.4} y2={axisY} stroke="#d9a441" strokeWidth={3} />
      <text x={x(theta) + 6} y={font * 1.1} fontSize={font * 1.1} fontWeight={700} fill="#d9a441">
        θ = {theta.toFixed(2)}
      </text>
      {mySignal !== null && (
        <>
          <line x1={x(mySignal)} x2={x(mySignal)} y1={font * 1.4} y2={axisY} stroke="#46b98a" strokeDasharray="4 3" strokeWidth={2} />
          <text x={x(mySignal) - 6} y={font * 1.1} textAnchor="end" fontSize={font} fill="#46b98a">
            you
          </text>
        </>
      )}
      {placed.map((p, i) => (
        <circle key={i} cx={p.cx} cy={p.cy} r={p.s.sharp ? dot * 1.3 : dot} fill={attackColor(p.s.attack)} stroke={p.s.sharp ? '#fff' : 'none'} strokeWidth={1.5}>
          <title>{`signal ${p.s.x.toFixed(2)} · ${p.s.sharp ? 'sharp' : 'noisy'} · avg attack ${Math.round(p.s.attack * 100)}%`}</title>
        </circle>
      ))}
      {/* legend: attack size */}
      {legend.map((a, i) => (
        <g key={a} transform={`translate(${width - pad - (legend.length - i) * font * 3.4}, ${height - font * 0.3})`}>
          <circle cx={0} cy={-font * 0.35} r={font * 0.4} fill={attackColor(a)} />
          <text x={font * 0.6} y={0} fontSize={font * 0.9} fill="#9198a1">
            {Math.round(a * 100)}%
          </text>
        </g>
      ))}
    </svg>
  );
}

export function HistoryTable({ rounds, compact = false }: { rounds: PegPublicEpisode['rounds']; compact?: boolean }) {
  if (rounds.length === 0) return <p className="muted small">No rounds yet this episode.</p>;
  return (
    <table className={cx(compact && 'small')}>
      <thead>
        <tr>
          <th>Round</th>
          <th className="r">Rate</th>
          <th className="r">Reserves</th>
          <th className="r">Attack</th>
          <th>Result</th>
        </tr>
      </thead>
      <tbody>
        {rounds.map((r) => (
          <tr key={r.round}>
            <td className="num">
              {r.round}
              {r.statementIssued ? ' · statement' : ''}
            </td>
            <td className="r num">{r.rate}%</td>
            <td className="r num">{r.reservesUsed === null ? 'secret' : r.reservesUsed.toFixed(2)}</td>
            <td className="r num">{r.A === null ? '…' : pctText(r.A)}</td>
            <td className={cx(r.broke === true && 'neg', r.broke === false && 'pos')}>{r.broke === null ? 'pending' : r.broke ? 'BROKEN' : 'held'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function RulesText({ rules }: { rules: PegRules }) {
  const D = rules.devaluation;
  return (
    <ul className="small" style={{ paddingLeft: 18, margin: 0 }}>
      <li>
        The peg has a hidden strength <b>θ</b> (somewhere in {rules.thetaMin.toFixed(2)}–{rules.thetaMax.toFixed(2)}): the share of all speculators&apos; capacity needed to break it.
      </li>
      <li>
        Each episode, one committee defends the peg and knows θ exactly. Everyone else speculates and gets one private, noisy <b>signal</b> of θ (sharp ±{rules.sharpNoise.toFixed(2)} for about {Math.round(rules.sharpShare * 100)}% of you, noisy ±{rules.noisyNoise.toFixed(2)} for the rest).
      </li>
      <li>
        Each round the committee sets an interest rate ({rules.baseRate}–{rules.maxRate}%), may spend reserves (adds to θ for that round only, {rules.reserves.toFixed(2)} per episode), may make one verifiable statement per episode (an interval that contains θ), or may devalue.
      </li>
      <li>
        Then speculators choose how much of their ${rules.capacity.toLocaleString()} to attack with. If total attack &gt; θ + reserves, the peg <b>breaks</b>: attackers earn {Math.round(D * 100)}% minus the rate. If it holds, attackers lose the rate. Attacking pays on average when P(break) &gt; rate ÷ {D.toFixed(2)}.
      </li>
      <li>
        Committee score: {rules.strengthScaled ? `survive all ${rules.roundsPerEpisode} rounds +${money(rules.survivalBonus)} × (1 − θ); broken −${money(rules.breakPenalty)} × θ; devalue early −${money(rules.earlyDevalPenalty)} × θ` : `survive +${money(rules.survivalBonus)}; broken −${money(rules.breakPenalty)}; devalue early −${money(rules.earlyDevalPenalty)}`}; minus ${rules.rateCost} per rate point above {rules.baseRate}% per round and {money(rules.reserveCost)} per 1.0 of reserves.
      </li>
      <li>Points: each episode you speculate you get 0–100 by rank among that episode&apos;s speculators; your committee gets 0–100 by rank among committees. Everyone serves once. Talk to anyone.</li>
    </ul>
  );
}
