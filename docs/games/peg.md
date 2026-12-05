# The Peg

A currency peg has a hidden strength. Speculators each hold one noisy private signal of it and decide, round by round, how hard to attack. A small central bank committee knows the truth and defends: it sets interest rates, spends reserves, can make one verifiable public statement, or can give up and devalue. Committees rotate, so everyone defends the peg once and attacks it the rest of the time.

It tests higher-order beliefs (what do the others' signals say, and what do they think mine says?), Bayesian updating from public events, break-even reasoning under a cost of carry, and on the committee, what to reveal and when to quit. In-room talk is encouraged: coordinating an attack is the point.

## Rules (as players see them)

- The peg's hidden strength **θ** (between 0.15 and 0.85) is the share of all speculators' capacity needed to break it.
- **Episodes.** Each episode, one committee (about 3 players) defends the peg and sees θ exactly. Everyone else is a speculator. Committees rotate, one episode each, so everyone serves exactly once per game; committees are drawn to avoid teammates you've already been grouped with tonight.
- **Signals.** Each speculator gets ONE private signal per episode: θ plus noise. About a quarter get a **sharp** signal (noise ±0.04); the rest get a **noisy** one (±0.12). You know which kind you have.
- **Each round (4 per episode):**
  1. **Policy** (25 s). The committee shares one draft any member can edit:
     - an interest rate, 2–20%, which is the cost of attacking this round
     - reserves to deploy, which add to θ for this round only (0.25 per episode in total)
     - optionally its one statement per episode: the server publishes a true interval containing θ, exact or of width 0.10 / 0.20 / 0.40 (shown as ±0.05 / ±0.10 / ±0.20)
     - or **Devalue now**, which ends the episode.
     Anyone on the committee can lock the policy in early.
  2. **Attack** (25 s). Speculators see the rate, the reserves deployed and any statement, and choose an attack size: 0, 25, 50, 75 or 100% of $1,000. Your choice rests between rounds until you change it.
  3. **Result.** Total attack A = the average attack across all speculators. If **A > θ + reserves deployed**, the peg breaks and the episode ends.
     - Payoff when it breaks: attack × $1,000 × (30% − rate).
     - Payoff when it holds: −attack × $1,000 × rate.
     Attacking pays on average only if P(break) > rate ÷ 30%.
- **Committee score**, scaled by θ so committees are judged against the hand they were dealt:
  - survive all rounds: +$4,000 × (1 − θ)
  - broken: −$4,000 × θ
  - devalue early: −$2,000 × θ
  - minus $25 per rate point above 2% per round, and $4,000 per 1.0 of reserves spent (so $1,000 for all 0.25).
- **End of each episode:** the projector reveals θ, every speculator's signal (anonymously) coloured by how hard they attacked, and each round's attack against θ + reserves.

## Scoring

- **Speculators:** each episode you speculate in, you get 0–100 points by rank among that episode's speculators (by episode P&L; ties share).
- **Committees:** your committee gets 0–100 points by rank among all committees that served this round (by committee score); every member gets the same.
- **Round score = sum of your points.** Everyone has the same number of episodes, so committee duty is neither a bonus nor a penalty. The game's standings use this score.
- Raw dollars (speculating and committee, shown separately) are displayed but don't decide the ranking.
- **If the host ends the round early,** only completed episodes count; an episode in progress is thrown away. Players whose committee never got to serve then simply have no committee points, so let a scored round run to the end. Use *Max episodes* only for practice.

## How to run it (~30–35 minutes)

| Step | Preset | Time | Notes |
|---|---|---|---|
| Explain | – | 4–5 min | Projector "How it works" card. Key line: *the peg breaks if total attack beats θ + reserves; only the committee knows θ.* |
| Practice | **Tutorial** | ~5 min | One episode (the first committee), 3 rounds, 40 s policy / 35 s attack. Doesn't count. (Preset name: "Tutorial: 1 episode") |
| Game | **Standard** | ~20 min | One episode per committee: 15 players → 5 committees of 3 → 5 episodes of ≤ 4 min each (shorter when a peg breaks or is devalued) |
| Debrief | – | 3–5 min | See below |

- **Expert:** 5 rounds per episode, 20 s phases, fewer sharp signals and noisier noisy ones, and reserve deployments kept secret until the episode ends.
- **Committees** come from the lineup editor on the host dashboard ("Committee A, B, …"). Change *Committee size* to regroup. With fewer than ~6 players there are too few speculators to be interesting.

**Host controls during the round:**
- pause/resume
- *Next phase now* (ends policy, attack, result or reveal immediately)
- change any phase's length on the fly
- end early (completed episodes count) or abort

**The host screen shows everything:**
- θ and every speculator's signal, sharpness and current attack, with names
- the committee's live draft and who edited it
- costs, committee score and provisional points

Nobody else ever receives θ during an episode: the server only sends each player their own signal and the public board.

**Disconnects:** a speculator who drops keeps their resting attack (0 if they never chose), and the committee draft locks at the deadline even if nobody presses Lock in.

## The numbers behind the defaults

From `npx tsx sim/peg.ts --trials 3000`: 12 speculators per episode, θ uniform 0.15–0.85, speculators using the global-games threshold rule (attack fully iff P(break) > rate/devaluation, with P(break) from their signal, the statement and survived rounds).

| Committee policy | Break | Held | Devalued | Mean committee score |
|---|---|---|---|---|
| Passive (2%, nothing else) | 100% | 0% | 0% | −$1,997 |
| Fixed 8% | 87% | 13% | 0% | −$1,697 |
| Fixed 14% | 55% | 45% | 0% | −$896 |
| **Always max rate (20%)** | 26% | 75% | 0% | **−$473** |
| Max rate + spread reserves | 16% | 84% | 0% | −$1,094 |
| **Always devalue early** | 0% | 0% | 100% | **−$999** |
| Sensible committee (cheapest rate/reserves that deter, devalue if hopeless, exact statement when θ ≥ 0.5) | 0% | 74% | 26% | **+$121** |

- **Rates work.** Moving from 2% to 8%, 14% and 20% cuts the break rate from 100% to 87%, 55% and 26%.
- **Neither blunt strategy dominates.** Always max rate (−$473) and always devalue early (−$999) both lose to calibrating the defence to θ (+$121). The $25/point rate cost is what makes "always 20%" expensive (≈ $1,800 an episode). The θ-scaled outcomes make devaluing a weak peg cheap and devaluing a strong one costly.
- **Committee luck stays bounded.** For the sensible committee the mean score by θ bucket runs from −$445 (θ 0.15–0.30: devalue) through +$478 (θ 0.45–0.60) to +$201 (θ 0.75–0.85), so a committee dealt a weak peg isn't buried. Without θ-scaling, it would be a lottery on θ.
- **Statements matter, and vagueness can backfire.** With exact statements when strong, the sensible committee has 0% breaks. With no statements it has 1% breaks overall and 8% at θ 0.75–0.85 (score −$73 there). Always making a vague ±0.20 statement is worst (2% breaks overall, 8% at high θ), because an interval also caps how strong the peg can be.
- **Sharp signals pay.** Against a fixed 14% rate, sharp speculators average +$71 per episode and noisy ones +$45. Against the sensible committee, −$3 vs −$19.
- With this crowd, expect more breaks than the bots produce: humans coordinate out loud and test the committee early.

Everything is adjustable in the round settings (26 knobs under Structure, Timing, Peg & signals, Payoffs, Committee tools and Committee scoring).

## Debrief talking points

- **The reveal strip.** Did the attackers cluster below θ? Did sharp signals (white rings) attack earlier or harder? Where was the marginal attacker?
- **Global games (Morris & Shin, 1998).** With common knowledge of the fundamentals, currency attacks have multiple equilibria (attack if you think others will). Add a little private noise and a unique threshold appears: attack iff your signal is below x*, and the peg falls iff θ is below θ*. In the small-noise limit, θ* ≈ 1 − rate/devaluation. Raising the rate pushes θ* down: that's the committee's main lever.
- **Public information is powerful (Morris & Shin, 2002, "Social Value of Public Information").** A public statement coordinates everyone at once. It counts for more than its precision deserves because people also use it to guess what others will do. Did a statement trigger or stop an attack?
- **Bayesian persuasion (Kamenica & Gentzkow, 2011).** The committee can't lie, only choose how much to reveal. Revealing a strong peg kills attacks. Silence is itself a signal ("if it were strong, they'd say so"). A vague interval can hurt by capping the upside.
- **Black Wednesday (16 September 1992).** The Bank of England raised its rate from 10% to 12% and announced 15% the same day, and spent billions of reserves buying sterling. The UK still left the ERM that evening. George Soros's fund reportedly made about $1bn. Rate hikes that aren't believed don't deter.
- **SNB, January 2015.** The Swiss National Bank had defended a floor of 1.20 francs per euro since 2011 and called it a cornerstone of policy days before abandoning it without warning. The franc jumped by up to about 30% within minutes and several FX brokers failed. A peg's credibility is the committee's real reserve, and a surprise exit is the "devalue" button pressed at the worst possible time for everyone positioned on the peg.
