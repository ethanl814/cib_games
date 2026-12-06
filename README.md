# cib_games

Competitive quant trading and research games for CIB education sessions.

Players compete individually on their own laptops. The host runs everything from a dashboard (settings, groups, start/pause/end), and a projector view shows the action and each round's results. Each player keeps one identity (name + 4-digit PIN) across every game, so the night ends with one overall ranking, which stays private to the host until the final reveal.

| Game | Status | Docs |
|---|---|---|
| **Spread Cartel**: collude on wide spreads, catch cheaters, survive the regulator | ✅ playable | [docs/games/spread-cartel.md](docs/games/spread-cartel.md) |
| **Throw**: the card game: trade who wins the hand while each seat's owner controls its draws (and can throw it) | ✅ playable | [docs/games/throw.md](docs/games/throw.md) |
| **The Peg**: attack a currency peg on noisy private signals; rotating central bank committees defend it | ✅ playable | [docs/games/peg.md](docs/games/peg.md) |

On the night: [docs/runbook.md](docs/runbook.md) (step by step for the host). Background: [docs/event-plan.md](docs/event-plan.md).

---

## Put it online (free, ~10 minutes, once)

The game runs on [Render](https://render.com)'s free tier. Players just open a web address; nobody installs anything.

1. Go to **render.com** and sign up with your GitHub account (free).
2. Click **New → Blueprint**, pick the **cib_games** repository, and click **Apply**. Render reads `render.yaml` and builds the app (2-3 minutes).
3. When it says *Live*, you get an address like `https://cib-games-xxxx.onrender.com`. That's what players open.
4. Your host password: in Render, open the **cib-games** service → **Environment** → copy `HOST_KEY` (you can change it to anything you like).
5. Open `https://<your-address>/host` and enter the host key.

**Free-tier facts that matter**

- **It sleeps after 15 minutes with nobody connected** and takes about a minute to wake. Open the host page ~5 minutes before the session. While anyone is connected it stays awake.
- **A restart wipes the server's memory** (also on every redeploy). The host dashboard keeps an automatic backup of the whole event in your browser every 10 seconds. If the server ever comes back empty, a banner offers **Restore backup**; one click and players reconnect by themselves. You can also download a backup file from *Backup & reset*.
- **Don't push code changes during the event**: every push to the deployed branch redeploys (and restarts) the server.
- Render deploys the repository's default branch. Change it under the service's **Settings → Build & Deploy → Branch** if needed.

## Running the night

| Page | Who | What |
|---|---|---|
| `/` | players | join with name + PIN, then play |
| `/host` | you | players, set up rounds (preset, settings, groups), start/pause/end, the overall standings (private), backups |
| `/screen` | projector | join screen → live game → that round's reveal. Choose *Game* or *Join screen* from the host bar. Never shows the overall standings |

The host page opens with **Tonight's plan**: all nine rounds of the night in order (Spread Cartel → Throw → The Peg, practice round first in each), with what's done, what's live, what's next and a one-line note on what to say. For each step: **Set up** → glance at the groups/tables/committees (shuffled to avoid repeat partners; *Reshuffle* or move people by hand) → optionally tweak any setting → **Start round** → skip ahead with the game's *now ⏭* button if you're short of time → when it ends, the projector shows that round's reveal → *Join screen* between games if you like → next step. Any game and preset can also be started by hand from *Start a round*. Edit the plan in `client/src/runOfShow.ts`.

- A player who closes their laptop or loses Wi-Fi is put back automatically when they return; from another device they log in with the same name + PIN. Forgotten PIN: host → player's `⋯` → *Reset PIN*.
- Practice rounds never count. You can flip any finished round between *scored* and *practice* later.
- Standings: each game converts total P&L into rank points (100 for first, 0 for last, ties share); the overall total adds the games (equal weights by default, adjustable). *Download CSV* for the record.
- **The overall ranking is private.** Only the host page receives it (the server never sends it to players or the projector). Players see their own rank and P&L in each round they played, under *Your rounds*. Do the final reveal yourself; don't project the host page.
- After a rehearsal, *Backup & reset → Reset event* clears everything.

## Rehearse with bots

Fill any server (local or the Render one) with fake players that join and play like real ones:

```bash
npm run bots -- --url https://your-address.onrender.com --n 12
```

They run until you press Ctrl-C. Strategies are mixed (always collude, grim trigger, undercut, random). Remove them afterwards with *Reset event*.

## Development

Needs Node 20+.

```bash
npm install
```

```bash
npm run dev
```

opens the client on http://localhost:5173 (host key `dev`) with the server on :3000, both reloading on change.

```bash
npm test
```

runs unit tests (each game's rules and math, grouping, standings) and integration tests over real sockets: 15 to 40 players joining, name protection, hidden-information privacy, dropped connections, pause/resume and restart recovery in every game, a network-chaos run per game, and a whole night (all nine steps, all three games, two mid-round restarts) with the combined standings checked and kept private. `npm run test:slow` (~2 min) also plays every game on its own timers, with no host skipping.

```bash
npm run build && npm run e2e
```

runs the real-browser checks (needs Playwright installed globally) in `scripts/e2e/`: 12 player browsers (each its own profile, like separate laptops), a host and a projector join through the UI and play. One scenario per game (`cartel`, `throw`, `peg`), plus `night`, where the host runs the whole night from the run-of-show panel. The Spread Cartel scenario also reloads a player mid-round and kills the server, which comes back empty and is restored from the host's browser backup. `npm run e2e -- night --players 15 --scale 2` runs one scenario with 15 players and sharp screenshots. Screenshots land in `e2e-shots/<scenario>/`.

### How it's built

- **TypeScript end to end.** `server/` is Node + Express + Socket.IO; `client/` is React + Vite; `shared/` holds the protocol types.
- **Server-authoritative.** Browsers only send actions; each gets a view computed for its role (player / host / screen), so hidden information (rivals' quotes, the hidden market) never reaches a player's browser.
- **One process, state in memory**, snapshotted to `data/state.json` every second (restored on boot), plus the host-browser backup for hosts that wipe disks.
- **Every game is a plug-in**: `server/games/<id>/` implements the `GameModule` interface in `server/games/types.ts` (settings schema, presets, lineup, pure state transitions, per-role views), and `client/src/games/<id>/` provides `Player`, `Host` and `Screen` components. Register them in `server/games/registry.ts` and `client/src/games/registry.tsx`. The host dashboard builds each game's settings form from its schema automatically. Each game also has a bot (`scripts/bots/<id>.ts`, registered in `scripts/bots/index.ts`) and a browser scenario (`scripts/e2e/<id>.mjs`).
- **Bounded network work.** The player who acted gets their new view immediately; everyone else is updated by a broadcast at most every 100 ms, and only if their view changed. That keeps CPU flat on a free-tier host however fast people click.
- Game state is plain JSON with a seeded RNG inside it, and all timing comes from deadlines checked on a tick, so a saved game resumes exactly.
