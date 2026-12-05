# cib_games

Competitive quant trading and research games for CIB education sessions.

Players compete individually across several games on their own laptops. The host runs every game from a central dashboard (settings, start/stop, regrouping), and a projector view shows the market and the standings. Every player keeps one identity (name + PIN) across all games, so the night ends with a single overall ranking.

## Status

Design phase. No code yet.

- [`docs/game-ideas.md`](docs/game-ideas.md): the game catalog (v2), with the design rules every game has to meet
- [`docs/event-plan.md`](docs/event-plan.md): which three games to build first, the run of show, scoring, build order and tech stack

## Planned layout

```
server/   game server (Node + Socket.IO), one module per game in server/games/
client/   React app with three views: /play (players), /host (dashboard), /screen (projector)
sim/      balance simulations used to set each game's default settings
docs/     design docs
```
