import type { ReactNode } from 'react';
import { type BriefingFn, list, nice, pct } from '../../components/Briefing';

/** The Peg briefing, from the player's or the projector's game view. */
export const pegBriefing: BriefingFn = (g, ctx) => {
  const r = g.rules;
  const dev = r.devaluation;
  const exampleRate = 8;
  const committees: { episode: number; label: string; members: string[] }[] = g.episodesSummary ?? [];
  const mine = ctx.meName ? committees.find((c) => c.members.includes(ctx.meName!)) : undefined;
  const committeeSize = committees[0]?.members.length ?? 3;

  const thisRound: ReactNode[] = [
    `${g.totalEpisodes} episode${g.totalEpisodes === 1 ? '' : 's'}, one per committee. Each episode is a new peg with a new hidden strength and new signals, lasting up to ${r.roundsPerEpisode} attack rounds.`,
    `Each round: the committee sets its policy, then speculators choose their attack, then the result is shown. If the peg breaks, the episode ends.`,
    `The committee's tools: an interest rate from ${r.baseRate}% to ${r.maxRate}% (what attacking costs), reserves (${r.reserves} of extra strength per episode, ${r.reservesPublic ? 'announced when used' : 'kept secret until the end'})${
      r.statementAllowed ? ', one public statement giving a true range for the strength' : ''
    }, and devaluing early to cut its losses. If the committee devalues, the episode ends and attackers get nothing (no gain, no interest).`,
    `The committee scores for keeping the peg (more for a weak one), loses for a break (more for a strong one), and pays for high rates and reserves. Committees are ranked against each other.`,
    `About ${pct(r.sharpShare)} of speculators get a sharp signal (±${r.sharpNoise}); the rest get a rough one (±${r.noisyNoise}). You see which kind you have.`,
  ];
  if (committees.length) {
    thisRound.push(
      <>
        Committees: {committees.map((c, i) => (
          <span key={c.label}>
            {i > 0 && '; '}
            episode {c.episode}: {list(c.members)}
          </span>
        ))}
        .
      </>,
    );
  }

  return {
    lede: 'Make money attacking a currency peg, which only works if enough of the room attacks with you. Once, you defend it.',
    sections: [
      {
        heading: 'The setup',
        body: (
          <p>
            A central bank keeps its currency pegged at a fixed rate. Speculators (most of you) can attack the peg by betting it will break. If enough of you attack in the same round, the bank
            can&apos;t hold it: the currency drops <b>{pct(dev)}</b> and the attackers profit. If too few attack, the peg holds and attackers have paid interest for nothing.
          </p>
        ),
      },
      {
        heading: 'Your job',
        body: (
          <>
            <p>
              <b>As a speculator</b> (whenever you&apos;re not on the committee): each round, choose how much of your {nice(r.capacity)} to attack with: 0, 25, 50, 75 or 100%. It stays until you change it.
            </p>
            <p>
              <b>On the committee</b> ({committeeSize} people per episode, listed under This round): you see the peg&apos;s true strength and defend it.
            </p>
          </>
        ),
      },
      {
        heading: 'How you make money',
        body: (
          <>
            <p>
              The peg has a hidden <b>strength</b> between {r.thetaMin} and {r.thetaMax}: the share of all speculators&apos; money it takes to break it. If the total attack beats the strength (plus any
              reserves the bank uses), it breaks and you earn your attack × ({pct(dev)} − rate). If it holds, you pay your attack × rate.
            </p>
            <p className="example">
              Attack with $500 while the rate is {exampleRate}%: if the peg breaks you make $500 × {Math.round(dev * 100 - exampleRate)}% = {nice(500 * (dev - exampleRate / 100))}; if it holds you lose $500 ×{' '}
              {exampleRate}% = {nice(500 * (exampleRate / 100))}.
            </p>
          </>
        ),
      },
      {
        heading: 'What makes it tricky',
        body: (
          <p>
            Nobody but the committee knows the strength. You each get a private, noisy estimate of it, and your attack only pays if enough other people attack too. So you&apos;re guessing what the
            others believe, and what they think you believe. Talk, coordinate, bluff. The committee, meanwhile, decides how much to reveal.
          </p>
        ),
      },
    ],
    thisRound,
    you:
      ctx.mode === 'player' ? (
        mine ? (
          <>
            You sit on <b>Committee {mine.label}</b>, which defends the peg in <b>episode {mine.episode}</b>
            {mine.members.length > 1 ? <> with {list(mine.members.filter((n) => n !== ctx.meName))}</> : null}. In every other episode you&apos;re a speculator.
          </>
        ) : (
          <>You&apos;re a speculator in every episode of this round.</>
        )
      ) : undefined,
    scoring: (
      <p>
        Each episode, speculators are ranked against each other by profit (0 to 100 points), and each committee is ranked against the other committees. Your score is the sum of your points, so the
        committee turn neither helps nor hurts.
      </p>
    ),
  };
};
