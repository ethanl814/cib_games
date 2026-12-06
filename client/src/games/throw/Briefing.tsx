import { type BriefingFn, nice } from '../../components/Briefing';

/** Throw briefing, from the player's or the projector's game view. */
export const throwBriefing: BriefingFn = (g) => {
  const r = g.rules;
  const throwing = r.ownShortLimit > 0;
  const thisRound = [
    `${r.hands} hand${r.hands === 1 ? '' : 's'}. Each hand: ${r.tradeSeconds} s of trading, then up to ${r.maxDraws} draw rounds (${r.decideSeconds} s to choose Hit or Stand, then ${r.drawTradeSeconds} s more trading), then the reveal.`,
    throwing
      ? `You may bet against your own seat: sell up to ${r.ownShortLimit} of its contracts.`
      : 'You can’t bet against your own seat this round: you can only buy it or stay out.',
    r.ownerBonus > 0 ? `The owner of the winning seat gets a ${nice(r.ownerBonus)} bonus.` : 'No bonus for owning the winning seat.',
    r.form4 === 'phase'
      ? 'Form 4: after every trading window, each owner’s position in their own seat is published to the table.'
      : 'Positions are private until the reveal at the end of each hand.',
    r.houseMM
      ? 'A house market maker quotes every seat using only the face-up cards. It doesn’t know anyone’s face-down card, so you can beat it.'
      : 'No house market maker: every price comes from players.',
    `Limits: at most ${r.maxPosition} contracts long or short in any seat, ${r.maxOrderQty} per order.`,
    'Busts are not announced: a busted seat just looks like it stood, until the reveal. An owner who doesn’t choose hits below 17.',
  ];
  return {
    lede: 'Make money trading on which seat wins a blackjack hand, when every seat’s owner knows something you don’t.',
    sections: [
      {
        heading: 'The setup',
        body: (
          <p>
            Each table plays one blackjack-style hand with {r.seats} seats. Closest to 21 without going over wins (if everyone busts, the lowest total wins). Every seat has{' '}
            {r.hiddenCards === 1 ? 'a face-down card' : 'two face-down cards'} that only its owner sees, plus a face-up card everyone sees. You own one seat; empty seats are played by the house.
          </p>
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
              <b>Play your seat.</b> In each draw round you choose Hit (take a card, face up) or Stand. Nobody else knows your face-down card.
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
            Owners know their own card, and they control their own draws. If you&apos;re short your own seat, you can keep hitting until it busts: a <b>throw</b>. Every hit you see might be honest or a
            throw. Read the order flow, watch who buys their own seat, and bluff.
          </p>
        ) : (
          <p>
            Every owner knows something the rest of the table doesn&apos;t: their face-down card. Price the seats from what you can see, and read what other people&apos;s buying and selling tells you about
            their cards.
          </p>
        ),
      },
    ],
    thisRound,
    you: g.table ? (
      <>
        You&apos;re at <b>Table {g.table.label}</b>, and you own <b>Seat {g.mySeat + 1}</b>. Your face-down card is shown to you on your seat.
      </>
    ) : undefined,
    scoring: (
      <p>
        Your score is the money you end the round with: trading profit (contracts pay out after every hand){r.ownerBonus > 0 ? ' plus any owner bonus' : ''}. Players are ranked by it.
      </p>
    ),
  };
};
