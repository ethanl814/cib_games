# Event plan: first education session

Constraints: 10–15 players on laptops, one projector, the host running everything from a dashboard, games of 20–40 minutes, a practice round for each, individual final rankings, and mixed teams in at most one game.

## The pick

| Order | Game | Role in the night | Length |
|---|---|---|---|
| 1 | **Spread Cartel** | Opener. Simple controls, so it also teaches the platform | ~25 min |
| 2 | **Throw** | Main event: the card game, live trading | ~40 min |
| 3 | **The Peg** | Finale: asymmetric information, and the one team game | ~35 min |

**Why these three**

- **They cover what we asked for:** a card/trading game (Throw), an asymmetric-information game (The Peg) and one game with mixed teams (Peg committees). Spread Cartel adds repeated-game theory and inference from noisy feedback.
- **Build risk is staggered.** Cartel and Peg are round-based: everyone submits, the server resolves, no live order book. Only Throw needs real-time trading. If time runs short, two games are still safe.
- **They scale.** All three work from about 8 to 20+ players without redesign (see below).
- **They run in short cycles** (a period, a hand, an episode), so the host can stop at any boundary to fit the clock, and a player who drops out doesn't wreck anyone else's game.

**Why not the other two, yet**

- **Margin Call** is the best game on paper but the most likely to break live. Price impact, a margin engine and liquidation cascades need heavy simulation to balance; if predation happens instantly or never, the round is dead. Build it for session 2, on top of Throw's order book.
- **Data Room** is mostly solo, quiet and long. Better as a take-home or a separate research night.

## Comparison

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
| 0:10 | **Spread Cartel.** Explain (3 min), practice round with rivals' quotes visible (4), Round 1 (20 periods, ~7), regroup, Round 2 with leniency on (~7), debrief (2) |
| 0:35 | Break |
| 0:40 | **Throw.** Explain (5), 2 practice hands, 9 scored hands in 3 blocks, tables reshuffled between blocks |
| 1:20 | **The Peg.** Explain (6), practice episode, one scored episode per committee rotation (15 players = 5 episodes of ~4 min) |
| 1:55 | Final reveal (host reads the top places) and debrief |

**Difficulty ramps inside each game** (host-controlled; these are the defaults):

- **Cartel:** practice with quotes visible → Round 1 with quotes hidden → Round 2 regrouped, leniency on, more toxic flow.
- **Throw:** block 1 bans shorting your own seat (pure odds + flow) → block 2 allows it, owner bonus on → block 3 adds Form 4 disclosure.
- **Peg:** early episodes without the public statement → later episodes unlock the statement and early devaluation.

## Players, groups and rotation

- **Identity:** name + 4-digit PIN at join. A player can rejoin from any laptop with the same name and PIN; all state lives on the server.
- **Grouping:** the server assigns groups/tables each round to minimize repeat pairings (a greedy pass that penalizes pairs who've already played together). The host can override by hand.
- **Odd counts:** Throw fills empty seats with **house seats** (draw to 17, never trade). Cartel allows groups of 3–4. Peg committee size is a setting (2–3).
- **Late arrivals** join at the next round. A player who disconnects gets a passive default: Cartel keeps their last spread, Throw auto-plays their seat (stand on 17), Peg means no attack.

## Scoring across games

- Each game produces raw P&L per player. Dollar scales differ between games, so the official standings use **rank points per game**: 100 for first, 0 for last, linear in between, ties averaged. The host can weight games; default is equal.
- **Within each game, rankings remove luck where we can:**
  - Throw is ranked by duplicate comparison: your P&L against everyone who held the same seat on the same deal.
  - Cartel groups all face the same demand path (same random numbers), so groups are comparable. If group sizes differ, profit is normalized by that group's collusive benchmark.
  - Peg ranks speculators and committees separately in each episode, so committee duty is neither a bonus nor a penalty.
- The leaderboard shows rank points (official) and raw P&L per game.

## Rule decisions to settle before coding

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
| Spread Cartel | ✅ playable, 4 presets ([rules and host guide](games/spread-cartel.md)) |
| Throw | ✅ playable, 5 presets ([rules and host guide](games/throw.md)) |
| The Peg | ✅ playable, 3 presets ([rules and host guide](games/peg.md)) |
| Whole night with 15 players (sockets and real browsers), restarts and network chaos | ✅ tested |
| Dress rehearsal on the hosted URL with bots + a few members | before the session |
