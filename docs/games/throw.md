# Throw

A card game you trade. Each table plays a blackjack-style hand with 4–6 seats, and everyone trades contracts on which seat will win. You own one seat: you see its face-down card, and **you decide when it hits**. So if you're short your own seat, you can bust it on purpose. Was that hit a bad decision or a throw?

It tests pricing under uncertainty, reading order flow, insider trading, and the incentives that keep (or don't keep) insiders honest.

## Rules (as players see them)

- **Seats.** 5 seats per table by default. Each seat has one face-down card (only its owner sees it) and one face-up card. Players are spread over as few tables as possible; empty seats are **house seats**, which draw to 17 and never trade.
- **Winning.** Closest to 21 without going over wins (A = 1 or 11, J/Q/K = 10). If every seat busts, the lowest total wins. Ties split the pot.
- **Contracts.** Each seat has a contract, "Seat k wins", paying **$100** at the end of the hand (split if tied). Prices are 1–99 and trade on a live order book: bids, offers, partial fills, price-time priority. One seat always wins, so the prices should add up to about 100; the screen shows the sum of the bids and asks.
- **Hand flow** (all tables in lockstep):
  1. **Opening trade** (60 s).
  2. Up to 3 draw rounds. Each starts with a **decision window** (12 s; trading stays open), where every live seat's owner presses **Hit** or **Stand**. No choice means hit below 17. New cards land face up, then there's a **trading window** (20 s).
  3. **Reveal** (12 s): all cards turn over, contracts pay out, and every owner's position in their own seat is shown. A seat that busted after its owner chose to hit while short of it is flagged "thrown?".
- **Busts are silent.** A busted seat just looks like it stood, until the reveal.
- **Limits.** ±10 contracts per seat (resting orders count), at most 5 per order. **Own-seat short limit**: in the honest block you can't be short your own seat at all.
- **Owner bonus.** In the throwing blocks the winning seat's owner earns a bonus ($300 / $200).
- **Form 4.** In Block 3, every owner's position in their own seat is published to the table after each trading window.
- **House market maker** (on by default). It quotes every contract around a fair value computed only from the face-up cards (±6, size 3), refreshed after every draw. It's easy liquidity, and players who know more pick it off.
- **Score.** Your P&L. Each table has its own deck.

### Why every table gets its own deck

*Dealing* can also be set to **duplicate**: every table gets the same cards, and each hand you're scored against the players who held the same seat at the other tables, which cancels card luck. **It is off by default** because the projector shows all tables side by side and talking is encouraged. Players notice the identical boards within a hand, then simply ask the owner of the same seat at another table for "their" hidden card, or swap hidden cards with someone they never trade against. That destroys the hidden-information game. Use duplicate only when tables can't see or talk to each other.

## How to run it (~40 minutes)

Tables are reshuffled for every block (the platform avoids repeat tablemates).

| Step | Preset | Time | What it teaches |
|---|---|---|---|
| Explain | – | 5 min | The projector shows every table. Explain "one seat always pays 100" and that owners control draws |
| Practice | **Tutorial** | ~6 min | 2 hands, long windows, no shorting your own seat, no bonus. Use *Next phase now* once people get it |
| Block 1 | **Honest seats** | ~8 min | 3 hands. Insiders can only buy their own seat. Pricing, card counting, reading who's buying |
| Block 2 | **Throwing allowed** | ~8 min | Shorting your own seat (up to 10) is allowed, with a $300 owner bonus. Now every hit might be a throw |
| Block 3 | **Form 4** | ~8 min | Like Block 2, plus owners' own-seat positions are published after each window (bonus $200). Does disclosure deter, or just get gamed? |
| Debrief | – | 5 min | See below |

A hand takes at most about 2¾ minutes (60 + 3 × (12 + 20) + 12 s) and less when every seat stands early. **Expert** (45 / 10 / 15 s windows, no house market maker, throwing allowed, Form 4 on, $250 bonus) is there for a rematch.

| Players | Tables |
|---|---|
| 10 | 2 × 5 |
| 12 | 3 × 4 humans + 1 house seat each |
| 13 | 5, 4, 4 |
| 15 | 3 × 5 |
| 20 | 4 × 5 |

**Host controls:** pause/resume, *Next phase now*, change the length of any phase on the fly (applies from the next phase), end early (a hand that hasn't settled is thrown away), abort. The host screen shows everything: every hidden card and the next cards in each draw pile, owners' pending decisions, every position and cash balance, the house market maker's quotes and P&L, and the tape with names.

## The numbers behind the defaults

From `npx tsx sim/throw.ts` (20,000 simulated hands):

- **One hidden card, not two.** With two hidden cards plus an up card, 37.8% of seats bust on the deal (computed exactly), so most seats are dead before anyone acts and throwing rarely matters. With one hidden card nobody busts on the deal and **65% of seats face a real hit/stand choice**. The *Hidden cards per seat* setting still allows 2.
- **How hands go:** 0.9 draws per seat, 28% of seats bust, every seat busts in only 0.2% of hands, and the pot is split in 32% (20 and 21 are common). Up card matters: an ace wins 38%, a 10 25%, a 7 only 11%.
- **The house is honest about public info.** Its fair value is well calibrated: predicted 15.1% → realized 15.3%, 24.5% → 24.1%, 34.4% → 34.3%. It takes about 3 ms per table (2,500 simulations at every phase change).
- **The hidden card is worth about 11 price points** to its owner on average, and 10+ points on 44% of seats. That's the insider edge: about $110 a hand on 10 contracts.
- **Throwing** cuts a seat's win chance by 18.6 points on average. A throw gains `(100 × your short − bonus) × that drop`, so **throwing beats honest play exactly when you're short more than bonus/100 contracts**:

| Bonus | short 1 | short 2 | short 3 | short 4 | short 6 | short 10 |
|---|---|---|---|---|---|---|
| $0 | +$19 | +$37 | +$56 | +$74 | +$111 | +$186 |
| $200 (Block 3) | −$19 | $0 | +$19 | +$37 | +$74 | +$149 |
| $300 (Block 2) | −$37 | −$19 | $0 | +$19 | +$56 | +$130 |
| $500 | −$74 | −$56 | −$37 | −$19 | +$19 | +$93 |

  A token bonus (say $30) would never deter anything: shorting a single contract already makes throwing pay. With $300, a would-be thrower needs a short of 4+, which takes buyers. In Block 3, Form 4 makes that short visible. Block 3's lower bonus ($200, break-even at 2) tests whether disclosure alone keeps people honest.

## Debrief talking points

- **Who threw?** Go through the "thrown?" flags. Did the market price the throw risk before it happened? Did anyone keep buying a seat whose owner was clearly selling?
- **Insiders can't short their own stock.** US Section 16(c) bans officers and directors from short-selling their company's shares. That's Block 1's rule, and Block 2 shows why it exists.
- **Form 4 and Section 16.** Insiders must report trades within two business days, and Section 16(b) makes them give back profits from buy-sell round trips within six months. Did publishing positions change behaviour, or did people time their trades around the snapshots?
- **Point-shaving and match-fixing.** The 1919 Black Sox, the 1978–79 Boston College point-shaving scheme, and the NBA's 2024 lifetime ban of Jontay Porter for betting violations, including taking himself out of a game. A player who can influence the outcome and also bet on it is exactly a seat owner who can short their own seat.
- **Prediction-market manipulation.** If one trader leans hard on a contract, is it information or manipulation? The house market maker here was "honest but dumb". Who made money off it, and why?
- **If you ran duplicate dealing** (tables kept apart): compare two players who had the same cards at different tables. The difference in their P&L is pure skill.
