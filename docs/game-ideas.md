# Game ideas (v2)

v1 was interview-drill material (make a market, sum of cards). v2 throws that out. Every game here has to pass four tests:

1. **No answer key.** Your best move depends on what the other players do.
2. **Live math.** You're estimating odds, updating on new information, or sizing a position under time pressure.
3. **No fixed strategy survives.** Whatever wins round 1 should get exploited by round 3.
4. **A real story for the debrief.** Each game is built on a real market episode or a classic paper.

Every game ships with three presets the host can load and then tweak: **Tutorial** (the practice round, unscored), **Standard** and **Expert**. Every setting is editable from the host dashboard.

---

## 1. Throw (the card game)

**Core.** Tables of 5 seats. Each seat gets 2 hidden cards (only its owner sees them) and 1 face-up card. The table trades 5 contracts, "Seat *k* wins", each paying 100 if that seat finishes closest to 21 without going over.

- Exactly one contract pays 100, so the five prices should sum to 100. If they don't, there's free money.
- **The twist:** you can trade your own seat, and you decide its draws. If you're short your own seat, you can throw the hand by drawing until you bust.

**Settings that decide whether honesty pays**

- **Owner bonus:** paid to the owner of the winning seat, which makes throwing costly.
- **Own-seat short limit:** how far you may go short your own seat (0 turns throwing off).
- **Form 4 disclosure:** publishes each owner's position in their own seat, on a delay. Snapshots are periodic, so you can look long at the snapshot and be short at the bell.

**The learning curve.** Estimating odds, then reading the order flow, then asking "did seat 3 just throw it?", then bluffing: build a visible long in your own seat, sell it down quietly, go short, and throw.

**Duplicate dealing.** Every table plays the same cards in the same seats, and you're ranked against everyone who held your seat. Bad luck doesn't cost you rank; bad decisions do.

**Debrief:** match-fixing and point-shaving, insider reporting (Form 4 / Section 16), manipulation of prediction markets.

---

## 2. Margin Call

**Core.** Everyone runs a leveraged fund with a hidden position, in a single market where your own trades move the price.

- A fund that falls below its margin requirement is liquidated publicly: the tape shows the forced selling but not whose fund it is.
- **Hunt:** push the price into an over-levered fund's liquidation level, then buy back from its forced selling.
- **Bait:** fake distress to lure predators into shorts, then squeeze them. Shorts have margin too.
- **Rescue:** offer a struggling fund a private block trade at your price.

**Scenarios** (one per round). The best is **Archegos**: players are prime brokers to one hidden whale, each sees only their own exposure, and whoever sells the collateral first loses the least.

**Debrief:** Brunnermeier & Pedersen, "Predatory Trading" (2005); LTCM (1998); Archegos (2021), where the banks that sold first got out and Credit Suisse lost about $5.5B.

---

## 3. The Peg (asymmetric information + rotating teams)

**Core.** About twelve speculators get noisy private signals of how strong a currency peg is, and each round decide whether to attack it.

- A 3-person **central bank committee** knows the truth. It can raise rates (making attacks expensive), spend reserves, devalue early, and make one verifiable public statement whose precision it chooses.
- Whether to attack depends on what you think the others' signals say, and on what they think yours says. That's the Morris–Shin currency-attack model (global games). The committee's statement is a "what to reveal" problem: public information coordinates the crowd far more than private information does.
- Everyone serves on the committee once and never with the same teammates, so rankings stay individual.

**Debrief:** Black Wednesday (1992), when the Bank of England raised rates twice in one day and still left the ERM; Morris & Shin (1998, 2002); Kamenica & Gentzkow, "Bayesian Persuasion" (2011).

---

## 4. Spread Cartel

**Core.** Groups of market makers set their spreads secretly over about 30 fast periods.

- Quoting wide together pays. Undercutting pays more, for one period. You can't see rivals' quotes, only your own fills.
- Was a bad period low demand, an undercut, or toxic flow? Retaliate against bad luck and the cartel collapses into a price war.
- **Leniency program** (from round 2): the first market maker to report the cartel is rewarded and everyone else is fined.

**Debrief:** the 1990s NASDAQ "odd-eighths" scandal (Christie & Schultz, 1994), which ended in a settlement of about $1B; Green & Porter (1984) on collusion when you can't see cheating.

---

## 5. Data Room (research)

**Core.** 40 candidate features. A few are real but statistically weak, some fade over time, some are noisy copies of each other, and one is a trap that secretly uses future data. With 40 features, about 2 pure-noise ones will look significant at the 5% level by chance.

- Players get private feature sets and can sell copies to rivals: cash now, crowding later.
- Submissions are scored on a held-back year, with returns reduced when many players hold the same signal.

**Debrief:** Harvey, Liu & Zhu (2016) on multiple testing (why t > 3); McLean & Pontiff (2016) on decay after publication; the August 2007 quant quake (crowding).
