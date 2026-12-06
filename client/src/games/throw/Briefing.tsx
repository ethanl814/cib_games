import { type BriefingFn, nice } from '../../components/Briefing';
import { Die } from './common';

/** Throw briefing, from the player's or the projector's game view. */
export const throwBriefing: BriefingFn = (g) => {
  const r = g.rules;
  const throwing = r.ownShortLimit > 0;
  const thisRound = [
    `${r.hands} hand${r.hands === 1 ? '' : 's'}. Each hand: ${r.tradeSeconds} s of trading, then up to ${r.maxDraws} roll rounds (${r.decideSeconds} s for owners to choose Roll or Stop, then ${r.drawTradeSeconds} s more trading), then the reveal.`,
    throwing
      ? `You may bet against your own seat: sell up to ${r.ownShortLimit} of its contracts.`
      : 'You can’t bet against your own seat this round: you can only buy it or stay out.',
    r.ownerBonus > 0 ? `The owner of the winning seat gets a ${nice(r.ownerBonus)} bonus.` : 'No bonus for owning the winning seat.',
    r.form4 === 'phase'
      ? 'Form 4: after every trading window, each owner’s position in their own seat is published to the table.'
      : 'Positions are private until the reveal at the end of each hand.',
    r.houseMM
      ? 'A house market maker quotes every seat using only the face-up dice. It doesn’t know anyone’s secret dice, so you can beat it.'
      : 'No house market maker: every price comes from players.',
    `Limits: at most ${r.maxPosition} contracts long or short in any seat, ${r.maxOrderQty} per order.`,
    r.announceBusts
      ? 'Busts are announced as soon as they happen.'
      : `Busts are secret: only the owner knows. Empty seats are played by the house, which rolls while under ${r.houseRollBelow}; so does an owner who doesn’t choose.`,
  ];
  return {
    lede: 'Make money trading on which seat wins a dice hand, when every seat’s owner knows something you don’t.',
    sections: [
      {
        heading: 'The setup',
        body: (
          <>
            <p>
              Each table plays a hand with {r.seats} seats. Every seat has <b>two secret dice</b> that only its owner sees, plus <b>one face-up die</b>. A seat&apos;s total is all its dice added up, and the{' '}
              <b>highest total wins</b>. You own one seat; empty seats are played by the house.
            </p>
            <p className="example">
              <Die value={null} size="sm" /> <Die value={null} size="sm" /> <Die value={4} size="sm" /> <Die value={6} size="sm" /> Seat 2 shows a 4, then rolled a 6. Its owner knows the two secret dice; you
              only know they add up to 2–12.
            </p>
          </>
        ),
      },
      {
        heading: 'Your job',
        body: (
          <>
            <p>
              <b>Trade.</b> Buy and sell “Seat k wins” contracts with the others at your table, on any seat.
            </p>
            <p>
              <b>Play your seat.</b> In each roll round you choose <b>Roll</b> (one more die, face up, adds to your total) or <b>Stop</b> (done for this hand). But if a rolled die <b>matches either of your
              secret dice, your seat is bust</b> and can&apos;t win. With two different secret dice that&apos;s a 1 in 3 risk per roll; with a pair, 1 in 6. Only you know.
            </p>
          </>
        ),
      },
      {
        heading: 'How you make money',
        body: (
          <>
            <p>
              A “Seat 3 wins” contract pays <b>$100</b> if Seat 3 wins the hand and $0 if it doesn&apos;t. A price is basically the market&apos;s percent chance that seat wins, so all the seats&apos; prices
              should add up to about 100.
            </p>
            <p className="example">
              Buy Seat 3 at 30: if Seat 3 wins you make $70, if it loses you lose $30. Sell it at 30 instead and it&apos;s the reverse. Click <b>Buy</b> to take the cheapest offer or <b>Sell</b> to hit the
              best bid; or type a price and post your own <b>Bid</b> or <b>Offer</b> for others to take.
            </p>
          </>
        ),
      },
      {
        heading: 'What makes it tricky',
        body: throwing ? (
          <p>
            Owners know their own secret dice, whether they&apos;re bust, and they control their own rolls. If you&apos;re short your own seat, you can quietly sink it: stop on a low total, or roll into a bust
            nobody else can see. A seat that stops early might be cautious, bust, or thrown. Read the order flow, watch who sells their own seat, and bluff.
          </p>
        ) : (
          <p>
            Every owner knows something the rest of the table doesn&apos;t: their secret dice, and whether a roll has already bust them. A seat that keeps rolling may have a safe pair, be desperate, or be bust
            already. Price the seats from what you can see, and read what other people&apos;s buying and selling tells you.
          </p>
        ),
      },
    ],
    thisRound,
    you: g.table ? (
      <>
        You&apos;re at <b>Table {g.table.label}</b>, and you own <b>Seat {g.mySeat + 1}</b>. Your two secret dice are shown to you (tinted blue) on your seat.
      </>
    ) : undefined,
    scoring: (
      <p>
        Your score is the money you end the round with: trading profit (contracts pay out after every hand){r.ownerBonus > 0 ? ' plus any owner bonus' : ''}. Players are ranked by it.
      </p>
    ),
  };
};
