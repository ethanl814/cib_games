# Event plan: first education session

Constraints: 10–15 players on laptops, one projector, the host running everything from a dashboard, games of 20–40 minutes, a practice round for each, individual final rankings, and mixed teams in at most one game.

## The pick

| Order | Game | Role in the night | Length |
|---|---|---|---|
| 1 | **Throw** (dice) | Opener and main trading game: live order book on which seat wins; owners secretly control their rolls | ~40 min |
| 2 | **Turf** | Everyone against everyone at once on one city map; the best spot depends on where the room goes | ~25 min |
| 3 | **The Peg** | Finale: asymmetric information, and the one team game | ~35 min |

**Why these three** (revised after the first walkthrough)

- **Each has no obvious answer.** In Throw the best way to play your seat depends on how boldly the rest of the table rolls, and the secret dice make every trade a guess about what the owner knows. In Turf the best square depends on where everyone else goes, and the room keeps shifting. In The Peg an attack pays only if enough of the room attacks too.
- **Different skills.** Throw: pricing and reading order flow. Turf: out-thinking the room (level-k reasoning, crowding). The Peg: coordination under private information, plus one turn defending as a committee.
- **Nobody starts ahead.** Throw moved from blackjack to an original dice game so card players have no head start; Turf and The Peg are new to everyone.
- **What changed:** Spread Cartel was dropped: its one-number-per-period choice felt like it had an obvious answer (undercut). The blackjack version of Throw was replaced by dice. Both are kept in `reserve/`.

## Comparison (original candidates)

| | Spread Cartel | Throw | The Peg | Margin Call | Data Room |
|---|---|---|---|---|---|
| Mechanic | simultaneous rounds | live order book | simultaneous rounds + team role | live market + margin engine | submissions |
| Build effort | S | L | M | XL | M |
| Balance risk | low | medium | medium | high | medium |
| Time to explain | 3 min | 5 min | 6–7 min | 8–10 min | 5 min |
| 10 players | groups of 4/3/3 | 2 tables of 5 | 7 speculators + 3 on committee | ok | ok |
| 15 players | groups of 4/4/4/3 or 5×3 | 3 tables of 5 | 12 + 3 | ok | ok |
| On the projector | medium | high | high | high | low |

## Run of show (~2 hours)

| Time | Block |
|---|---|
| 0:00 | Doors. Everyone joins with name + PIN; the lobby is on the projector |
| 0:10 | **Throw.** Read the briefing together (3 min), 2 practice hands, 6 scored hands in 3 blocks, tables reshuffled between blocks |
| 0:50 | Break |
| 1:00 | **Turf.** Briefing (2), practice (3 turns), Round 1 (4 turns), Round 2 with city events (4 turns), debrief |
| 1:25 | **The Peg.** Briefing (3), practice episode, one scored episode per committee rotation (15 players = 5 episodes of ~4 min) |
| 2:00 | Final reveal (host reads the top places) and debrief |

**Difficulty ramps inside each game** (host-controlled; these are the defaults):

- **Throw:** block 1 bans shorting your own seat (pure odds + flow) → block 2 allows it, owner bonus on → block 3 adds Form 4 disclosure.
- **Turf:** practice with free moves → Round 1 with a $100 move fee → Round 2 adds a city event every turn and a double-points last turn.
- **Peg:** early episodes without the public statement → later episodes unlock the statement and early devaluation.

## Players, groups and rotation

- **Identity:** name + 4-digit PIN at join. A player can rejoin from any laptop with the same name and PIN; all state lives on the server.
- **Grouping:** the server assigns groups/tables each round to minimize repeat pairings (a greedy pass that penalizes pairs who've already played together). The host can override by hand.
- **Odd counts:** Throw fills empty seats with **house seats** (roll while under 14, never trade). Turf puts everyone on one map, scaled to 800 customers per player. Peg committee size is a setting (2–3).
- **Late arrivals** join at the next round. A player who disconnects gets a passive default: Throw plays their seat by the house rule, Turf keeps their store where it was, The Peg keeps their last attack.

## Scoring across games

- Each game produces raw P&L per player. Dollar scales differ between games, so the official standings use **rank points per game**: 100 for first, 0 for last, linear in between, ties averaged. The host can weight games; default is equal.
- **Within each game, rankings remove luck where we can:**
  - Throw: each table rolls its own dice, and your score is your P&L. (Duplicate dice, scoring you against everyone who held the same seat on the same dice, is a host option for when tables can't talk to each other.)
  - Turf has no luck in the map: everyone faces the same city, so results come only from where people choose to stand.
  - Peg ranks speculators and committees separately in each episode, so committee duty is neither a bonus nor a penalty.
- The leaderboard shows rank points (official) and raw P&L per game.

## Original design notes (Spread Cartel and blackjack Throw have since been retired to `reserve/`)

**Throw**

- **Duplicate dealing needs a separate draw pile per seat.** With one shared deck, seat 1 hitting at table A but standing at table B shifts every later card, and the tables stop being comparable. So each seat gets its own pre-dealt stack: seat *k*'s *n*-th hit is the same card at every table. All stacks come from one 52-card deck, so card counting still works.
- **Someone always wins:** highest total ≤ 21 wins; if every seat busts, the lowest total wins; ties split the 100.
- **Draw structure (proposed):** simultaneous draw rounds. All seats choose hit/stand at once, new cards land face up, 20 s of trading, repeat up to 3 times.
- **Trading (proposed):** one anonymous limit order book per seat contract (5 per table), prices 0–100, a position limit per contract, shown as a compact 5-column ladder with keyboard shortcuts.

**The Peg**

- **Model (proposed):** hidden peg strength θ. Each round, speculators choose an attack size from 0 to 1. The peg breaks if total attack exceeds θ plus reserves spent. If it breaks, attackers earn the devaluation on their size; if it holds, they pay the carry cost, which rate hikes increase. The committee scores for survival minus the cost of rate hikes and reserves; early devaluation is a smaller, certain loss.
- **Signals:** each speculator sees θ plus noise, with noise levels that differ by player (host setting).
- **Episode length:** 3–4 rounds per episode. The peg can break in any round and reserves run down, which makes it dynamic and watchable.
- **Talking:** coordination is the point, so in-room talk is encouraged. The committee huddles away from the room.
- **Committee input:** any member can submit; the decision locks for that round.

**Spread Cartel**

- **Market:** spreads from a menu of 1–8 ticks. Orders arrive at a random rate driven by a hidden demand shock; each order goes to the tightest quote (ties split). A share of orders is toxic and costs whoever fills it.
- **Feedback:** your own fills and P&L only; optionally a delayed, noisy market-volume print.
- **Group chat on**, so an explicit cartel is possible. That's what gives leniency teeth: the first to report gets immunity and a reward; the rest are fined a multiple of their profit above the competitive benchmark.

## Build order

1. **Platform core:** join with PIN, lobby, host dashboard (settings forms generated from each game's settings list), projector view, game plug-in interface, rank-points leaderboard, crash-safe state snapshots, and bots that can fill 15 seats for testing.
2. **Spread Cartel:** the smallest game; proves the platform end to end.
3. **Throw:** the biggest; adds the order book, which Margin Call reuses later.
4. **The Peg:** reuses Cartel's round engine and adds team roles.
5. **Balance simulations** for each game before freezing the presets.
6. **Dress rehearsal** with bots and a few club members.

## Tech stack

- **TypeScript end to end:** Node server with Socket.IO (WebSockets with automatic reconnect), React + Vite client with three views: `/` (players), `/host`, `/screen`.
- **Server-authoritative:** clients only send actions. Hidden information (cards, signals, θ) never leaves the server except in the owner's own view, so nobody can read it from browser dev tools. With this crowd, someone will try.
- **State in memory, snapshotted to disk** every few seconds, so a server crash mid-game can resume where it stopped.
- **One deployable on a cloud host** (Render's free tier, chosen). Campus Wi-Fi often blocks laptops from reaching each other, so a server on the host's laptop may be unreachable.
- **Host access** is protected by a secret key set in an environment variable.

## Decisions so far

- **Session:** about a week away (early December 2026). Build order: platform + Spread Cartel first (done), then Throw, then The Peg.
- **Hosting:** Render free tier (see the README for setup). Free hosting wipes the disk on restart, so the host dashboard keeps a rolling backup of the event in the host's browser and offers a one-click restore.
- **In-room talking:** allowed and encouraged in every game. Spread Cartel also has an in-game group chat for groups spread across the room.
- **Final standings:** the three games count equally (weights are adjustable on the host dashboard if we change our minds). The overall ranking is private to the host until the final reveal; players see only their own result in each round.

## Status

| Piece | State |
|---|---|
| Platform: join with PIN, host dashboard with run-of-show, projector, groups that avoid repeat partners, rank-point standings, autosave + browser backup, bots | ✅ built and tested |
| Throw (dice) | ✅ playable, 5 presets ([rules and host guide](games/throw.md)) |
| Turf | ✅ playable, 4 presets ([rules and host guide](games/turf.md)) |
| Spread Cartel, blackjack Throw | retired, kept in `reserve/` |
| The Peg | ✅ playable, 3 presets ([rules and host guide](games/peg.md)) |
| Whole night with 15 players (sockets and real browsers), restarts and network chaos | ✅ tested |
| Dress rehearsal on the hosted URL with bots + a few members | before the session |
