# Host runbook

Everything the host needs on the night, in order. Game rules and debrief notes live in `docs/games/`.

## A week before

- Deploy (README → *Put it online*). Note the address and the `HOST_KEY`.
- Rehearse once on the real address: open `/host`, `/screen`, and `/` on your phone, then fill the room with bots: `npm run bots -- --url https://<address> --n 14`. Play a round of each game. Then *Backup & reset → Reset event*.
- Decide the projector setup: one laptop drives the projector with `/screen` full-screen (F11); you run `/host` on a second laptop (or a second browser window on another screen).

## 30 minutes before

1. Open `https://<address>/host` (wakes the server if it was asleep; give it a minute).
2. Check the event is empty (*Players 0*). If a rehearsal is still there: *Backup & reset → Reset event*.
3. Open `/screen` on the projector laptop and full-screen it. Host bar → *Projector shows: Join screen*.
4. Keep the host page open all night: it keeps the server awake and keeps the backup.

## Doors (10 min)

- Players open the address on the projector, pick a name (as they want it on the leaderboard) and a 4-digit PIN.
- Watch the player list on the host page fill up (green dot = online). Fix typos with `⋯ → Rename`.
- Tell everyone: *keep this tab open; if your laptop dies, log in again anywhere with the same name and PIN.*

## Running each game

The same loop for every game:

1. Host page → pick the game's preset (practice first).
2. Look at the groups/tables/committees. Late arrivals: *+ Add N new players*. Someone leaving: `out` next to their name before you start.
3. *Start round*. Projector → *Game*.
4. During the round you can pause, skip ahead (*Next period/phase now*), change the timer, end early (what's done counts) or abort (nothing counts).
5. When it ends, the projector shows the reveal: this is the moment to debrief.
6. Between games: projector → *Standings*.

Suggested night (~2 hours): Spread Cartel (~25 min) → break → Throw (~40 min) → The Peg (~35 min) → final standings. Details per game are in `docs/games/`.

## When something goes wrong

| Problem | Fix |
|---|---|
| A player can't get in: "name is taken" | It's their name with a different PIN. Host → `⋯ → Reset PIN` and tell them the new one. |
| A player's laptop died | Log in on any other laptop with the same name + PIN. They rejoin the round in progress. |
| A player shows a red dot | They're offline. The game plays a safe default for them until they're back (see each game's doc). |
| Someone joined twice under two names | Host → `⋯ → Remove` on the extra one (only between rounds). |
| Round started with the wrong settings | *Abort* (nothing counts) and start again. |
| A practice round got scored, or vice versa | *Rounds played* → tick or untick *scored*. |
| The server restarted (everyone sees "Connecting…", then the host page shows *Restore backup*) | Click **Restore backup**. Players reconnect by themselves. A live round comes back paused: press *Resume*. |
| The site is slow to load the first time | The free server was asleep. Wait ~1 minute. |
| Campus Wi-Fi blocks the site | Have people connect their laptop to their phone's hotspot. |
| You lost the host key | Render dashboard → the service → *Environment* → `HOST_KEY`. |

## After

- Host → *Download CSV* (standings) and *Backup & reset → Download backup file* to keep a record.
- *Reset event* before the next session.
