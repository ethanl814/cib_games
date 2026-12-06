# Throw

A dice game you trade. Each table plays a hand with 4–6 seats, and everyone trades contracts on which seat will win. You own one seat: you see its two **secret dice**, and **you decide whether it rolls**. A roll that matches one of your secret dice busts your seat, and only you know. So if you're short your own seat, you can quietly sink it. Was that early stop nerves, a secret bust, or a throw?

It tests pricing under uncertainty, reading order flow, insider trading, and the incentives that keep (or don't keep) insiders honest. Nobody has played it before, so nobody starts ahead (an earlier blackjack version gave card players a head start; it's kept in `reserve/`).

## Rules (as players see them)

- **Seats.** 5 seats per table by default. Each seat has **two secret dice** (only its owner sees them) and **one face-up die**. Players are spread over as few tables as possible; empty seats are **house seats**, which roll while under 14 and never trade.
- **Total.** A seat's total is all its dice added up. **Highest total wins**, among seats that didn't bust. If every seat busted, the highest total wins anyway. Ties split the pot.
- **Rolling.** In each of 3 roll rounds, every owner chooses **Roll** (one more die, face up, added to the total) or **Stop** (done for this hand). No choice means "roll while under 14".
- **Bust.** A rolled die that matches **either secret die** busts the seat: 1 in 3 per roll with two different secret dice, 1 in 6 with a pair. The owner sees it at once; **nobody else is told**. A bust seat looks like any other and can even keep rolling. (A host setting announces busts instead.) The starting face-up die never busts anyone.
- **Contracts.** Each seat has a contract, "Seat k wins", paying **$100** at the end of the hand (split if tied). Prices are 1–99 and trade on a live order book: bids, offers, partial fills, price-time priority. One seat always wins, so the prices should add up to about 100; the screen shows the sum of the bids and asks.
- **Hand flow** (all tables in lockstep):
  1. **Opening trade** (90 s).
  2. Up to 3 roll rounds. Each starts with a **decision window** (25 s; trading stays open). New dice land face up, then there's a **trading window** (35 s).
  3. **Reveal** (15 s): all dice turn over, contracts pay out, and every owner's position in their own seat is shown. A seat whose owner was short it and then sank it (stopped below the house line, or rolled into a bust) is flagged "THROWN?".
- **Limits.** ±10 contracts per seat (resting orders count), at most 5 per order. **Own-seat short limit**: in the honest block you can't be short your own seat at all.
- **Owner bonus.** In the throwing blocks the winning seat's owner earns a bonus ($300 / $200).
- **Form 4.** In Block 3, every owner's position in their own seat is published to the table after each trading window.
- **House market maker** (on by default). It quotes every contract around a fair value computed only from the face-up dice (±6, size 3), refreshed after every roll. It's easy liquidity, and players who know more pick it off.
- **Score.** Your P&L. Each table rolls its own dice.

What each player sees on their own seat: their secret dice (tinted blue), their exact total, and which numbers would bust them ("Rolling busts you on a 2 or a 5 (1 in 3)"). Every other seat shows two face-down dice, its face-up dice, and "face-up N + 2 secret".

### Why every table rolls its own dice

*Dealing* can also be set to **duplicate**: every table gets the same dice, and each hand you're scored against the players who held the same seat at the other tables, which cancels dice luck. **It is off by default** because the projector shows all tables side by side and talking is encouraged: players would notice identical boards and simply ask the owner of the same seat at another table for "their" secret dice. Use duplicate only when tables can't see or talk to each other.

## How to run it (~40 minutes)

Tables are reshuffled for every block (the platform avoids repeat tablemates).

| Step | Preset | Time | What it teaches |
|---|---|---|---|
| Explain | – | 3 min | Read the briefing together on the projector. Stress: a contract pays $100; prices add to ~100; your own secret dice and busts are yours alone |
| Practice | **Tutorial** | ~9 min | 2 hands, long windows, no shorting your own seat, no bonus. Use *Next phase now* once people get it |
| Block 1 | **Honest seats** | ~10 min | 2 hands. Insiders can only buy their own seat. Pricing, and reading who's buying |
| Block 2 | **Throwing allowed** | ~10 min | Shorting your own seat (up to 10) is allowed, with a $300 owner bonus. Now every early stop might be a throw |
| Block 3 | **Form 4** | ~10 min | Like Block 2, plus owners' own-seat positions are published after each window (bonus $200). Does disclosure deter, or just get gamed? Skip it if you're short of time |
| Debrief | – | 5 min | See below |

A hand takes at most about 4¾ minutes (90 + 3 × (25 + 35) + 15 s) and less when every seat stops early. **Expert** (50 / 15 / 20 s windows, no house market maker, throwing allowed, Form 4 on, $250 bonus) is there for a rematch.

| Players | Tables |
|---|---|
| 10 | 2 × 5 |
| 12 | 3 × 4 humans + 1 house seat each |
| 13 | 5, 4, 4 |
| 15 | 3 × 5 |
| 20 | 4 × 5 |

**Host controls:** pause/resume, *Next phase now*, change the length of any phase on the fly (applies from the next phase), end early (a hand that hasn't settled is thrown away), abort. The host screen shows everything: every secret die and the next dice each seat would roll, owners' pending decisions, every position and cash balance, the house market maker's quotes and P&L, and the tape with names.

## The numbers behind the defaults

From `npx tsx sim/throw.ts` (20,000 simulated hands, 5 seats):

- **How hands go** (everyone using the house rule): 1.4 rolls per seat, 37% of seats bust, every seat busts in 0.6% of hands, the pot is split in 23%, and the winning total is usually 15–19.
- **There's no single right way to play your seat.** The best policy depends on the table:

  | The rest of the table… | Best reply for you (win rate, fair share 20%) |
  |---|---|
  | rolls while under 14 (cautious) | roll while under 17 (38%) |
  | rolls every round (reckless) | stop at once (19%) or roll every round (20%): most of them bust |
  | rolls while under 17 | roll while under 20 (29%) |

  So owners have to read their table, and traders have to read the owners.
- **The secret dice are worth about 7 price points** to their owner on average before any roll, and 10+ points on a fifth of seats. On top of that the owner learns about a bust the moment it happens, which can move the price from 30 to 0.
- **The quiet throw.** Stopping at once cuts a seat's win chance from about 20% to 5% (a drop of 15 points). Rolling every round is the bold play, not sabotage (it *raises* the win chance against a cautious table). A throw gains `(100 × your short − bonus) × 0.15`, so **throwing beats honest play exactly when you're short more than bonus/100 contracts**:

  | Bonus | short 1 | short 2 | short 3 | short 4 | short 6 | short 10 |
  |---|---|---|---|---|---|---|
  | $0 | +$15 | +$30 | +$44 | +$59 | +$89 | +$148 |
  | $200 (Block 3) | −$15 | $0 | +$15 | +$30 | +$59 | +$118 |
  | $300 (Block 2) | −$30 | −$15 | $0 | +$15 | +$44 | +$104 |
  | $500 | −$59 | −$44 | −$30 | −$15 | +$15 | +$74 |

  With $300, a would-be thrower needs a short of 4+, which takes buyers. In Block 3, Form 4 makes that short visible; its lower bonus ($200, break-even at 2) tests whether disclosure alone keeps people honest.
- **The house is honest about public info**: its fair value comes from 2,500 simulations of the face-up dice at every phase change (a few ms per table).

## Debrief talking points

- **Who threw?** Go through the "THROWN?" flags. Did the market price the throw risk before it happened? Did anyone keep buying a seat whose owner was clearly selling?
- **Silent busts.** A bust seat's owner knows its contract is worth 0 while everyone else still prices it at 20+. That's the purest insider information in the game. Who sold a dead seat, and who bought it?
- **Insiders can't short their own stock.** US Section 16(c) bans officers and directors from short-selling their company's shares. That's Block 1's rule, and Block 2 shows why it exists.
- **Form 4 and Section 16.** Insiders must report trades within two business days, and Section 16(b) makes them give back profits from buy-sell round trips within six months. Did publishing positions change behaviour, or did people time their trades around the snapshots?
- **Point-shaving and match-fixing.** The 1919 Black Sox, the 1978–79 Boston College point-shaving scheme, and the NBA's 2024 lifetime ban of Jontay Porter for betting violations, including taking himself out of a game. A player who can influence the outcome and also bet on it is exactly a seat owner who can short their own seat.
- **The synthetic short.** Even when you can't sell your own seat, buying every *other* seat pays off exactly when yours loses, so you can still profit from sinking it. Did anyone find it? It's why real insider rules look at economic exposure (options, swaps), not just the shares you hold, and the THROWN? flag and Form 4 here, which only see own-seat contracts, miss it too.
- **Prediction-market manipulation.** If one trader leans hard on a contract, is it information or manipulation? The house market maker here was "honest but dumb". Who made money off it, and why?
