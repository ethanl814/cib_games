# Reserve: retired games

Games we built and played but took out of the night. Their code is kept here exactly as it last
worked, so you can bring one back. Nothing in this folder is built, tested or served.

| Folder | What it was | Replaced by | Last working commit |
|---|---|---|---|
| `spread-cartel/` | **Spread Cartel**: groups of dealers quote a spread each period; the tightest quote gets the customers. A repeated prisoner's dilemma with hidden quotes, a secret round length, news (adverse selection) and a leniency program. | Turf | `be0e94c` |
| `throw-blackjack/` | **Throw (blackjack version)**: the same trading game as today's Throw, but each seat was a blackjack hand (hidden card, hit/stand, closest to 21). Retired because blackjack players had a head start. | Throw (dice) | `be0e94c` |

Each folder mirrors where the files lived:

| In the folder | Goes back to |
|---|---|
| `server/` | `server/games/<id>/` (cartel: `server/games/cartel/`; blackjack Throw replaces `server/games/throw/`) |
| `client/` | `client/src/games/<id>/` |
| `bots/` | `scripts/bots/<id>.ts` |
| `test/` | `test/` |
| `docs/` | `docs/games/` |
| `e2e/` | `scripts/e2e/` |
| `sim/` | `sim/` |

## Bringing Spread Cartel back

The easiest way is git, which restores everything as it was in that commit:

```bash
git checkout be0e94c -- server/games/cartel client/src/games/cartel scripts/bots/cartel.ts test/cartel.engine.test.ts docs/games/spread-cartel.md scripts/e2e/cartel.mjs
```

Then register it again in `server/games/registry.ts` (`cartelModule`), `client/src/games/registry.tsx`
(`cartel: { Player, Host, Screen, Rules, briefing, summary }`) and `scripts/bots/index.ts`
(`cartelBot`), and add its steps to `client/src/runOfShow.ts`. Its styles are still in
`client/src/styles.css` (search for `cartel`). The host page's briefing preview needs its settings
mapped to `rules` (see `hostBriefingView` in `client/src/pages/HostApp.tsx` at that commit).

## Bringing blackjack Throw back

It replaces the dice version (same game id, `throw`). Restore the files from `be0e94c`:

```bash
git checkout be0e94c -- server/games/throw client/src/games/throw scripts/bots/throw.ts sim/throw.ts test/throw.engine.test.ts test/throw.integration.test.ts docs/games/throw.md
```

The browser scenario at that commit (`scripts/e2e/throw.mjs`) also expects the blackjack screens.
