# Spread Cartel

Market makers in small groups secretly choose how wide to quote. Customers trade with whoever is tightest. Quoting wide *together* pays; undercutting pays more, for a period. You only ever see your own fills, so when a period goes badly you have to work out whether demand dried up, informed traders ran you over, or someone in your group cut you. In the leniency round, a regulator is watching and the first to snitch walks away with immunity and a reward.

It tests repeated-game reasoning, Bayesian inference from noisy feedback, expected-value calculation under elasticity, and reading people in the room.

## Rules (as players see them)

- You're in a group of 3–5 market makers. Each **period** (15 s by default) you set your **quote width**: 1–8 ticks from fair value. Your quote rests until you change it.
- Every customer order goes to the **tightest** quote in your group; ties are split at random. Each fill earns `width × $10`.
- Customers are price-sensitive: the wider the group's best quote, the fewer orders arrive. Order flow is random, and a hidden market regime drifts between slow, normal and busy.
- **News** periods bring informed traders: each informed fill costs `(6 − your width)` ticks. Quotes of 6+ ticks don't get hit.
- You see only your own fills and P&L, never your rivals' quotes. Group chat is on and talking in the room is encouraged.
- The round ends at a **random period** nobody knows in advance (16–22 by default; players aren't told the range).
- **Leniency round:** each period, each group has a 5% chance of a regulator audit. If the group's *best* quote averaged at least 2.5 ticks over its last 4 non-news periods, everyone is fined 2× their *excess profit* (profit above a 1-tick margin since the last conviction). Pressing **Report** first gives you immunity and 50% of the fines collected. A report without enough evidence costs $100.
- Score = net P&L. At the end, the projector reveals everyone's quotes period by period.

## How to run it (~25 minutes)

| Step | Preset | Time | Notes |
|---|---|---|---|
| Explain | – | 3 min | Use the projector's "How it works" card. Say: *you only see your own fills* |
| Practice | **Tutorial** | 3–4 min | 8 periods of 20 s; rivals' quotes visible; no shocks, news or regulator. Use *Next period now* to speed up once people get it |
| Round 1 | **Round 1: Standard** | ~5 min | Hidden quotes, hidden length, demand regimes, occasional news (revealed after the period) |
| Debrief 1 | – | 2 min | The reveal heatmap: who undercut when, and how groups reacted |
| Round 2 | **Round 2: Leniency** | ~5 min | Groups are reshuffled automatically; audits + report button; more news |
| Debrief 2 | – | 3 min | See below |

**Expert** (fast periods, thinner flow so monitoring is noisier, news never announced, audits and leniency) is there for a rematch.

Host controls during a round: pause/resume, *Next period now*, change seconds per period on the fly, end early (completed periods count), abort (nothing counts). The host screen shows everything: live quotes, the hidden demand regime, news, each group's evidence level, fine exposure, and group chats.

## The numbers behind the defaults

With the defaults (6 orders per market maker per period at a 1-tick quote, elasticity 0.25, $10/tick, 4 MMs, normal demand):

| Scenario | Per MM per period |
|---|---|
| Everyone competitive (1 tick) | 6 fills × 1 tick ≈ **$60** |
| Everyone colludes at 4 ticks (joint optimum on the grid) | 2.8 fills × 4 ≈ **$113** |
| You undercut to 3 while the others sit at 4 | 14.6 fills × 3 ≈ **$437** for that period |

- **Collusion pays about 1.9× competition, and a one-period cheat pays about 3.9× collusion.** With grim-trigger punishment, collusion survives only if the chance of the game continuing exceeds ≈ 0.86 for groups of 4 (≈ 0.80 for groups of 3). Bigger groups are harder to hold together.
- **Monitoring is noisy on purpose.** With everyone at 4 ticks, the chance you get zero fills in a period with nobody cheating is ≈ 6% in a normal market but ≈ 24% in a slow one. If someone undercuts you, it's 100%. "Was I cheated?" is a real Bayesian question, and punishing bad luck starts price wars (Green & Porter).
- **The regulator's screen looks at the best quote customers got**, so a group can sit just under the 2.5-tick threshold (everyone at 2: ≈ $93 each, perfectly legal) or gamble above it.
- **Leniency is strong by default.** After 4 periods colluding at 4 ticks, a reporter collects ≈ $1,000 and each groupmate is fined ≈ $680. If round 2 turns into a pure race to press Report, lower *Reporter reward* (e.g. 0.25) or raise *Report cooldown*.
- Order flow scales with group size, so per-player P&L is comparable across groups of 3, 4 and 5. Every group faces the same market draws (demand regime, news, order randomness), so groups are compared fairly.

All of this is adjustable in the round's settings (27 knobs, grouped under Structure, Market, Toxic flow, Information and Regulator).

## Debrief talking points

- **The reveal heatmap.** White outlines mark the tightest quote while someone else was wider: who took the flow. Look for collusion forming, the first cheat, the punishment phase, and whether it recovered.
- **NASDAQ odd-eighths (1994).** Christie & Schultz noticed NASDAQ dealers almost never quoted odd eighths, which kept spreads at 25¢ instead of 12.5¢. Within days of the paper's press coverage, spreads in Amgen, Cisco and Microsoft collapsed. It led to DOJ and SEC action and a ≈ $1B class-action settlement.
- **Green & Porter (1984).** Cartels with noisy monitoring go through periodic price wars triggered by bad luck, not cheating. Did any group start a war over a slow market?
- **Leniency programs** (US DOJ 1993, revised). Immunity for the first to confess turns a cartel into a prisoner's dilemma: the fear that someone else will report first is enough to make you report. Most cartel cases are now uncovered this way.
- **The 2013 FX scandal.** Traders at several banks coordinated in a chat room they called "The Cartel". Chat logs were the evidence. (The host could read your group chat the whole time.)
- **Regulatory screens can be gamed.** Groups that parked at 2 ticks stayed under the threshold. What would a better screen look at?
