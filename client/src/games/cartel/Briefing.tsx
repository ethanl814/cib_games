import type { ReactNode } from 'react';
import { type BriefingFn, list, nice, pct } from '../../components/Briefing';

/** Spread Cartel briefing, from the player's or the projector's game view. */
export const cartelBriefing: BriefingFn = (g, ctx) => {
  const r = g.rules;
  const groupSize: number = g.group?.members?.length ?? Math.max(2, Math.round((g.groups ?? []).reduce((a: number, x: any) => a + x.members.length, 0) / Math.max(1, (g.groups ?? []).length)));
  const flow = (w: number) => r.ordersPerMM * groupSize * Math.exp(-r.elasticity * (w - 1));
  const collude = (4 * flow(4) * r.tickValue) / groupSize;
  const undercut = 3 * flow(3) * r.tickValue;
  const compete = (1 * flow(1) * r.tickValue) / groupSize;
  const price = (t: number) => `$${(100 + t * 0.1).toFixed(2)}`;

  const thisRound: ReactNode[] = [
    g.totalPeriods ? `${g.totalPeriods} periods of ${r.periodSeconds} seconds.` : `Periods of ${r.periodSeconds} seconds. The round ends at a random period nobody knows in advance, so there's no "last round" to cheat on.`,
    r.showRivalQuotes ? 'Practice help: you can see everyone’s quote in your group.' : 'You only see your own fills, never the others’ quotes.',
  ];
  if (r.newsProb > 0) {
    thisRound.push(
      `Some periods bring news: informed traders also show up and trade against the best quote, costing ${r.jumpTicks} ticks minus your width on each of their trades. Quotes of ${r.jumpTicks}+ ticks are safe. ${
        r.newsVisibility === 'before' ? 'News is announced at the start of the period.' : r.newsVisibility === 'after' ? 'You learn about news after the period.' : 'News is never announced.'
      }`,
    );
  } else thisRound.push('No news periods this round.');
  if (r.auditProb > 0 || r.leniency) {
    thisRound.push(
      <>
        <b>A regulator is watching.</b>{' '}
        {r.auditProb > 0 ? `Each period there's a ${pct(r.auditProb)} chance it audits your group. ` : ''}
        If your group&apos;s best quote averaged {r.evidenceThreshold}+ ticks over the last {r.evidenceWindow} normal periods, everyone is fined {r.fineMultiple}× what they earned above a 1-tick margin.
        {r.leniency && ` The Report button: the first player to report the cartel is immune and gets ${pct(r.rewardShare)} of the fines. A report without enough evidence costs ${nice(r.falseReportPenalty)}.`}
      </>,
    );
  }
  if (r.chat) thisRound.push('Your group has a private chat. Talking out loud is fine too.');

  return {
    lede: 'Earn as much as you can as one of a handful of dealers in a stock, while your rivals try to do the same.',
    sections: [
      {
        heading: 'The setup',
        body: (
          <p>
            You and {groupSize - 1} others are the only dealers in one stock. Its fair value is <b>$100.00</b> and it never moves. Each period, a few customers come to buy or sell 100 shares, and
            every one of them trades with whoever in your group offers the <b>best price</b>.
          </p>
        ),
      },
      {
        heading: 'Your job',
        body: (
          <p>
            Pick one number each period: your <b>width</b>, from 1 to {r.maxWidth} ticks of 10¢. Width 4 means you buy at {price(-4)} and sell at {price(4)}. The narrowest width in your group is the best
            price. Your choice stays until you change it.
          </p>
        ),
      },
      {
        heading: 'How you make money',
        body: (
          <>
            <p>
              Each customer you trade with earns you your width × ${r.tickValue}. Width 4 earns ${r.tickValue * 4} a customer. Ties split the customers. Wider quotes scare some customers away.
            </p>
            <p className="example">
              If everyone in your group quotes 4, each of you earns about <b>{nice(collude)}</b> a period. If you quote 3 while the others stay at 4, you get every customer: about <b>{nice(undercut)}</b>{' '}
              that period. If everyone undercuts down to 1, each earns about {nice(compete)}.
            </p>
          </>
        ),
      },
      {
        heading: 'What makes it tricky',
        body: (
          <p>
            Quoting wide together is best for the group, but each of you gains by undercutting the others. If you get no customers, was it a betrayal or just a slow market? Make deals, threaten, forgive:
            nothing anyone promises is binding.
          </p>
        ),
      },
    ],
    thisRound,
    you: g.group ? (
      <>
        You&apos;re in <b>Group {g.group.label}</b> with {list(g.group.members.filter((m: any) => m.id !== g.me).map((m: any) => m.name))}.
      </>
    ) : undefined,
    scoring: <p>Your score is your total profit for the round{r.auditProb > 0 || r.leniency ? ', after any fines and rewards' : ''}. Players are ranked by it.</p>,
  };
};
