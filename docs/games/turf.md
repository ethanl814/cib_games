# Turf

Everyone opens a store on **one shared city map at the same time**, and every customer walks to the nearest store. The busiest neighbourhood is only worth it if not everyone goes there, and everyone in the room is thinking the same thing. After each turn the whole room sees where everyone went, and adjusts.

It's a spatial positioning game against the whole room at once (like Colonel Blotto, but about *where* rather than *how much*). It teaches Hotelling's law, level-k thinking ("what will they do, given what they think I'll do?"), and why crowded trades pay less.

## Rules (as players see them)

- **The map.** A city grid (40 × 24 squares) with a few named neighbourhoods of different sizes (Downtown ≈ 3,100 customers, Harbor ≈ 1,500, …) and a thin spread of customers everywhere. Brighter = more customers. The map holds **800 customers per player**, so a fair share is about $800 a turn however many play.
- **A turn.** Everyone clicks (or taps) a square to put their store there, in secret, and can change their mind until the timer ends. Then **all stores appear at once**.
- **Scoring.** Every customer goes to the **nearest store** (straight-line distance) and is worth **$1** to it. Customers exactly halfway between stores are split; two stores on the same square split everything they win (the map fans them out with a ×2 badge).
- **Next turn.** Your store **stays where it is** unless you move it. Moving costs a fee (Round 1 and 2: $100) in the turn you move.
- **"I'm done".** When every player has pressed it, the turn ends early.
- **Preview.** From turn 2, pointing at a square shows how many customers it would get *if everyone else stayed where they were last turn*. They usually don't.
- **City events** (Round 2). From turn 2, one neighbourhood booms (2.5× customers) or slumps (30% of them) for that turn only. It's announced at the start of the turn, before anyone moves.
- **Store sizes** (Expert only). A Store reaches 1.2× as far as a Kiosk ($450 a turn), a Flagship 1.4× ($1,000 a turn): a customer compares distance ÷ reach. If your neighbour goes big too, nobody gains ground and you both pay, so it's an arms race.
- **Score.** Total profit over the round: customers won, minus fees (and store costs). In Round 2 the last turn's customers count double (fees don't).

What each player sees: the heat map with neighbourhood names, everyone's stores and territory lines from the end of last turn (your area shaded in your colour), your current spot (marked "You"; a dashed ring shows the spot you're moving away from), the preview, a count of who has placed and who's done, last turn's top 5, and their own turn-by-turn results. Nobody sees anyone's new spot until the turn ends, except the host.

## How to run it (~25 minutes)

Everyone plays on one map, so there are no groups or tables to arrange. A new map is drawn for each round.

| Step | Preset | Time | What it teaches |
|---|---|---|---|
| Explain | – | 2 min | Read the briefing together on the projector: it shows the round's map. "Every customer walks to the nearest store; the busiest area only pays if not everyone goes there." |
| Practice | **Tutorial** | ~5 min | 3 turns on a small map with 3 neighbourhoods, moving is free |
| Round 1 | **Location** | ~8 min | 4 turns, 4 neighbourhoods, $100 to move. After turn 1, ask who went to the biggest neighbourhood and whether it paid |
| Round 2 | **Shifting city** | ~8 min | 4 turns, 5 neighbourhoods, $100 to move, one city event a turn from turn 2, last turn's customers count double |
| Debrief | – | 3 min | See below |

A turn is up to 100 s (first turn) or 75 s (later turns), plus 15 s of results; with everyone pressing "I'm done" it's usually much quicker. **Expert** (6 turns, events, store sizes, $150 to move, 75 / 50 s, no preview) is there for a rematch.

**Host controls:** pause/resume, *End this turn now* / *Next turn now*, change the length of the first turn, later turns or the results on the fly, end early (finished turns count, the one being placed doesn't), abort. The host map can show **this turn's secret choices** as players make them, or last turn (what players see), and the player table shows who has placed, who's done, and everyone's profit.

## The numbers behind the defaults

From `npx tsx sim/turf.ts` (12 simple bots, 30 maps × 4 turns with events):

- **Chasing the best spot is the trap.** Bots that all compute "the best spot if everyone stays put" crowd the same squares and end up with the *least* (about 580 customers a turn against a fair share of 800). Bots that sit in a busy neighbourhood and mostly stay do best (about 1,500). People will figure this out faster than bots do, and then the room shifts again.
- **Big swings.** A lone store in a booming neighbourhood can take 5,000–8,000 customers in a turn, a crowded one 30. That's what makes the reveal fun on the projector.
- **Store sizes are an arms race** (why they're Expert only): one player upsizing alone gains about +760 (Store) or +1,040 (Flagship) a turn after costs, but if everyone upsizes, territories are exactly what they were and everyone has paid. That's a prisoner's dilemma, which is why the standard rounds use city events instead.
- **Fast.** Scoring a turn for 40 players takes milliseconds; the preview runs in the browser.

## Debrief talking points

- **Hotelling's law.** Why do gas stations, coffee shops and fast-food chains cluster? With two sellers on a line, both end up in the middle. With more, it gets messy, and in two dimensions there's often no stable layout at all, which is why the room kept moving.
- **Level-k thinking.** Level 0 goes to the biggest neighbourhood. Level 1 avoids it because level 0 will be there. Level 2 goes back… Where did the room settle, and who was one step ahead?
- **Crowded trades.** An edge everyone piles into gets split. Quant funds call it crowding: when everyone runs the same signal, it pays less and unwinds together. The neighbourhood everyone left was the best trade.
- **Squeezing.** Placing right next to a rival takes the half of their customers on your side. Who got squeezed, and did they move?
- **Events** (Round 2). When a neighbourhood boomed, did everyone chase it and split it, or did the people who stayed put elsewhere win?
- **Commitment.** The $100 move fee makes staying a credible threat. Did anyone stay put on purpose to keep a neighbourhood for themselves?
