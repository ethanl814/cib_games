# Host runbook

Everything the host needs on the night, in order. Game rules and debrief notes live in `docs/games/`.

## A week before

- Deploy (README → *Put it online*). Note the address and the `HOST_KEY`.
- **Walk through it alone:** host page → *Practice bots* → 11 → *Add*; join as yourself in a private window; open `/screen` in another tab; run *Tonight's plan*. Then *Remove* the bots and *Backup & reset → Reset event*.
- Try the site once in Safari on a Mac and on an iPhone (the automated checks used Chrome).
- Decide the projector setup: one laptop drives the projector with `/screen` full-screen (F11); you run `/host` on a second laptop or another screen. Never project the host page: it shows the private standings.

## 30 minutes before

1. Open `https://<address>/host` (wakes the server if it was asleep; give it a minute).
2. Check the event is empty (*Players 0*). If a rehearsal is still there: *Backup & reset → Reset event*.
3. Open `/screen` on the projector laptop and full-screen it. Host bar → *Projector shows: Join screen*.
4. Keep the host page open all night: it keeps the server awake and keeps the backup.

## Doors (10 min)

- Players open the address on the projector, pick a name (as they want it on the leaderboard) and a 4-digit PIN.
- Watch the player list on the host page fill up (green dot = online). Fix typos with `⋯ → Rename`.
- Tell everyone: *keep this tab open; if your laptop dies, log in again anywhere with the same name and PIN.*
- Point out **Rules** and **Chat** in the top bar: rules for the current game any time, a room chat and private messages. Talking out loud is encouraged too.

## Running each game

Follow **Tonight's plan** at the top of the host page. It lists the nine rounds in order, ticks off what's been played, highlights the next step with a one-line note on what to say, and folds to one line while a round is live. For each step:

1. **Set up** on the highlighted step.
2. Look at the tables / committees (Turf has none: everyone plays on one map). Late arrivals: *+ Add N new players*. Someone leaving: `out` next to their name before you start.
3. **Start round.** Nothing is timed yet: every laptop and the projector show a one-page **briefing**: what's going on (the story), what you do, how you make money with a worked example, what makes it tricky, this round's settings, and the player's own seat / group / committee. Players press *I've read it*; your page counts them (*9 of 12 players ready · waiting for …*) and shows the same briefing. Walk the room through it on the projector the first time each game comes up.
4. **Begin play** when people are ready (you don't have to wait for everyone). The clock starts now, so reading time never eats into the round. *Cancel* backs out without scoring anything.
5. During the round you can pause, skip ahead (the game's *Next … now* button), change the timer, end early (what's done counts) or abort (nothing counts).
6. When it ends, the projector shows the reveal: this is the moment to debrief.
7. Between games: projector → *Join screen* (or leave the last reveal up).

**The overall standings are private.** They're only on your host page; players and the projector never receive them. Players see only their own rank and P&L for each round. Don't put the host page on the projector.

| Step | Game · round | ~min | Counts? |
|---|---|---|---|
| 1 | Throw · Tutorial | 9 | practice |
| 2–4 | Throw · Blocks 1, 2, 3 (honest → throwing allowed → Form 4) | 3 × 10 | ✓ |
| – | break (projector: join screen) | 10 | |
| 5 | Turf · Tutorial | 5 | practice |
| 6–7 | Turf · Round 1 (location), Round 2 (shifting city) | 2 × 8 | ✓ |
| 8 | The Peg · Tutorial (1 episode) | 6 | practice |
| 9 | The Peg · Main game (everyone sits on a committee once) | 25 | ✓ |
| – | final reveal: read the top places from your host page | 5 | |

About two hours with debriefs and briefings (give the first briefing of each game 2–3 minutes; repeat rounds of the same game need only a few seconds). Short on time? Use the *Next … now* button, drop Throw Block 3, or end The Peg early (completed episodes count, but players whose committee hasn't served yet miss their committee points). Rules, numbers and debrief notes per game are in `docs/games/`.

## When something goes wrong

| Problem | Fix |
|---|---|
| A player can't get in: "name is taken" | It's their name with a different PIN. Host → `⋯ → Reset PIN` and tell them the new one. |
| A player's laptop died | Log in on any other laptop with the same name + PIN. They rejoin the round in progress. |
| A player shows a red dot | They're offline. The game plays a safe default until they're back: Throw plays their seat by the house rule (roll while under 14); Turf keeps their store where it was (if they never placed one, they win nothing that turn); The Peg keeps their last attack size (committee members' teammates decide without them). |
| Someone joined twice under two names | Host → `⋯ → Remove` on the extra one (only between rounds). |
| Round started with the wrong settings | *Abort* (nothing counts) and start again. |
| A practice round got scored, or vice versa | *Rounds played* → tick or untick *scored*. |
| The server restarted (everyone briefly sees "Connecting…") | Nothing: your host page restores the event by itself and players reconnect with the same login. A live round comes back paused: press *Resume*. If a banner offers *Restore backup* instead, click it. |
| Chat gets out of hand | Host page → *Chat* → untick *Private messages on* or *Chat on*. |
| You want to tell everyone something | Host page → *Chat* → type it → *Announce*. It pops up on every player's screen. |
| The site is slow to load the first time | The free server was asleep. Wait ~1 minute. |
| Campus Wi-Fi blocks the site | Have people connect their laptop to their phone's hotspot. |
| You lost the host key | Render dashboard → the service → *Environment* → `HOST_KEY`. |

## After

- Host → *Download CSV* (standings) and *Backup & reset → Download backup file* to keep a record.
- *Reset event* before the next session.
