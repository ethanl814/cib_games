import type { ReactNode } from 'react';
import { type BriefingFn, nice } from '../../components/Briefing';
import { TurfMapCanvas, colorOf } from './common';

/** Turf briefing, from the player's, the projector's or the host's game view. */
export const turfBriefing: BriefingFn = (g, ctx) => {
  const r = g.rules;
  const spots: { name: string; customers: number }[] = g.map?.spots ?? [];
  const big = spots[0];
  const small = spots[spots.length - 1];
  // a crowd big enough that being alone in the smallest neighbourhood beats it
  const crowd = big && small ? Math.max(3, Math.ceil(big.customers / Math.max(1, small.customers)) + 1) : 4;
  const players = g.players?.length ?? 0;
  const fair = players ? Math.round((g.map?.total ?? 0) / players / 50) * 50 : r.customersPerPlayer;

  const thisRound: ReactNode[] = [
    `${r.turns} turns. You get ${r.firstTurnSeconds} s to place your store in the first turn and ${r.turnSeconds} s in later turns, then everyone sees the results for ${r.revealSeconds} s. When everyone presses “I’m done”, the turn ends early.`,
    r.moveFee > 0 ? `Your store stays put between turns. Moving it costs ${nice(r.moveFee)} in the turn you move.` : 'Your store stays put between turns, but moving it is free this round.',
    r.events
      ? 'City events: from turn 2, one neighbourhood booms (2.5× customers) or slumps (30% of them) for one turn. It’s announced at the start of the turn, before anyone moves.'
      : 'The map stays the same every turn.',
    ...(r.sizes
      ? [
          `Store sizes: a Store reaches ${r.reach.store}× as far as a Kiosk and costs ${nice(r.storeCost)} a turn; a Flagship reaches ${r.reach.flagship}× and costs ${nice(r.flagshipCost)} a turn. If your neighbour goes big too, nobody gains ground and you both pay.`,
        ]
      : []),
    ...(r.lastTurnDouble ? ['The last turn’s customers count double (moving fees don’t).'] : []),
    r.preview
      ? 'From turn 2, pointing at a square shows how many customers it would get if everyone else stayed where they were. They usually don’t.'
      : 'No customer preview this round: work it out from the map.',
  ];

  return {
    lede: 'Win customers by putting your store where they are, while everyone else in the room picks a spot at the same time.',
    sections: [
      {
        heading: 'The setup',
        body: (
          <p>
            The whole room plays on <b>one city map</b>. Brighter areas have more customers: {spots.length} neighbourhoods
            {big ? (
              <>
                {' '}
                (the biggest, {big.name}, has about {big.customers.toLocaleString('en-US')})
              </>
            ) : null}
            , plus a few customers spread everywhere. Every player has one store.
          </p>
        ),
      },
      {
        heading: 'Your job',
        body: (
          <p>
            Each turn, click a square to put your store there. You can change your mind until the timer ends. Then <b>all stores appear at once</b>, and you see where everyone went.
          </p>
        ),
      },
      {
        heading: 'How you make money',
        body: (
          <>
            <p>
              Every customer walks to the <b>nearest store</b> and is worth <b>$1</b> to it. Customers exactly halfway between two stores are split. About {nice(fair)} per player per turn is a fair share.
            </p>
            {big && small && big !== small && (
              <p className="example">
                If {crowd} people all go to {big.name} (≈{big.customers.toLocaleString('en-US')}), they split it: about {(Math.round(big.customers / crowd / 10) * 10).toLocaleString('en-US')} each. Whoever is alone in {small.name} (≈
                {small.customers.toLocaleString('en-US')}) beats all of them.
              </p>
            )}
          </>
        ),
      },
      {
        heading: 'What makes it tricky',
        body: (
          <p>
            The best spot depends on where everyone else goes, and they&apos;re all thinking the same thing. The busiest neighbourhood is only worth it if not everyone goes there. Squeezing in right next to a
            rival takes the half of their customers on your side. After each turn everyone sees the map and adjusts, so think one step ahead of the room.
          </p>
        ),
      },
      // the projector shows the map as soon as the round begins; on players' screens it's worth a look now
      ...(g.map && ctx.mode !== 'screen'
        ? [
            {
              heading: 'This round’s city',
              body: <TurfMapCanvas map={g.map} stores={[]} tint="none" />,
            },
          ]
        : []),
    ],
    thisRound,
    you:
      ctx.mode === 'player' && typeof g.myIndex === 'number' ? (
        <>
          You&apos;re on the map with {players - 1} other player{players === 2 ? '' : 's'}. Your colour is{' '}
          <span className="turf-swatch" style={{ background: colorOf(g.myIndex), verticalAlign: 'middle' }} />.
        </>
      ) : undefined,
    scoring: (
      <p>
        Your score is your total profit over the {r.turns} turns: customers won{r.moveFee > 0 ? ', minus moving fees' : ''}
        {r.sizes ? ' and store costs' : ''}
        {r.lastTurnDouble ? ', with the last turn’s customers doubled' : ''}. Players are ranked by it.
      </p>
    ),
  };
};
