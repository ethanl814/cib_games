// The suggested order of rounds for an education night. The host dashboard shows it as a
// checklist: what's been played, what's next, and a one-click "Set up" for each step.
// Edit freely: unknown games or presets are simply shown as unavailable.

export interface ShowStep {
  gameId: string;
  presetId: string;
  title: string;
  minutes: number;
  /** One line for the host: what to say or watch for. */
  note: string;
}

export const RUN_OF_SHOW: ShowStep[] = [
  { gameId: 'throw', presetId: 'tutorial', title: 'Throw · Tutorial', minutes: 9, note: 'Start round, then read the briefing with the room on the projector before Begin play. Say: a contract pays $100 if that seat wins; you see your own two secret dice and choose Roll or Stop; a roll matching a secret die busts you, and only you know. Prices across seats add to ~100.' },
  { gameId: 'throw', presetId: 'block1', title: 'Throw · Block 1 (honest seats)', minutes: 10, note: 'Nobody can short their own seat yet: pure pricing and reading the order flow.' },
  { gameId: 'throw', presetId: 'block2', title: 'Throw · Block 2 (throwing allowed)', minutes: 10, note: 'Owners may now short their own seat and sink it (stop low, or roll into a secret bust). Watch the THROWN? flags in the reveal.' },
  { gameId: 'throw', presetId: 'block3', title: 'Throw · Block 3 (Form 4)', minutes: 10, note: 'Owners’ positions in their own seat are published after each trading window. Debrief: insider reporting, match-fixing. Skip this block if you’re short of time.' },
  { gameId: 'turf', presetId: 'tutorial', title: 'Turf · Tutorial', minutes: 5, note: 'Read the briefing together first. Say: click the map to put your store down; every customer walks to the nearest store; the busiest area only pays if not everyone goes there. Press “I’m done” to end a turn early.' },
  { gameId: 'turf', presetId: 'round1', title: 'Turf · Round 1 (location)', minutes: 8, note: 'Stores now stay put and moving costs $100. After turn 1, press Pause during the results and ask: who went to the biggest neighbourhood, and was it worth it?' },
  { gameId: 'turf', presetId: 'round2', title: 'Turf · Round 2 (shifting city)', minutes: 8, note: 'Each turn one neighbourhood booms or slumps (announced first); the last turn’s customers count double. Debrief: Hotelling (why stores cluster), crowded trades.' },
  { gameId: 'peg', presetId: 'tutorial', title: 'The Peg · Tutorial (1 episode)', minutes: 6, note: 'Read the briefing together first. Say: your signal is the peg’s strength plus noise; attack pays if enough people attack. One committee knows the truth.' },
  { gameId: 'peg', presetId: 'standard', title: 'The Peg · Main game', minutes: 25, note: 'Everyone sits on a committee once. Debrief: Black Wednesday, global games, what the statement did.' },
];
