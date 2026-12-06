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
  { gameId: 'cartel', presetId: 'tutorial', title: 'Spread Cartel · Tutorial', minutes: 5, note: 'Start round, then read the briefing with the room on the projector before Begin play. Say: pick a width each period; the tightest quote gets every order; wider quotes scare customers. Rivals’ quotes are visible only in this practice round.' },
  { gameId: 'cartel', presetId: 'standard', title: 'Spread Cartel · Round 1', minutes: 7, note: 'Quotes are now hidden and the round length is secret. After: show the reveal and ask who undercut first.' },
  { gameId: 'cartel', presetId: 'leniency', title: 'Spread Cartel · Round 2 (leniency)', minutes: 8, note: 'New groups. Regulator audits + Report button: first to report is immune. Debrief: NASDAQ odd-eighths, leniency programs.' },
  { gameId: 'throw', presetId: 'tutorial', title: 'Throw · Tutorial', minutes: 7, note: 'Read the briefing together first. Say: contracts pay $100 if that seat wins; you see your own hidden card and decide your hits. Prices across seats should add to ~100.' },
  { gameId: 'throw', presetId: 'block1', title: 'Throw · Block 1 (honest seats)', minutes: 8, note: 'Nobody can short their own seat yet: pure pricing and order flow.' },
  { gameId: 'throw', presetId: 'block2', title: 'Throw · Block 2 (throwing allowed)', minutes: 8, note: 'Owners may now short their own seat and bust it on purpose. Watch the THROWN? flags in the reveal.' },
  { gameId: 'throw', presetId: 'block3', title: 'Throw · Block 3 (Form 4)', minutes: 8, note: 'Owners’ positions in their own seat are published after each trading window. Debrief: insider reporting, match-fixing.' },
  { gameId: 'peg', presetId: 'tutorial', title: 'The Peg · Tutorial (1 episode)', minutes: 6, note: 'Read the briefing together first. Say: your signal is the peg’s strength plus noise; attack pays if enough people attack. One committee knows the truth.' },
  { gameId: 'peg', presetId: 'standard', title: 'The Peg · Main game', minutes: 25, note: 'Everyone sits on a committee once. Debrief: Black Wednesday, global games, what the statement did.' },
];
