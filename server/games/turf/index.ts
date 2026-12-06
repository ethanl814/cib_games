import type { GameModule } from '../types.js';
import * as E from './engine.js';
import type { TurfSettings, TurfState } from './engine.js';

const D = E.DEFAULT_SETTINGS;

// Ramp up: the tutorial is just "pick a spot"; round 1 adds the move fee; round 2 adds city events
// and a double-points last turn. Store sizes are for the expert preset only.
const tutorial: Partial<TurfSettings> = { turns: 3, spots: 3, moveFee: 0, sizes: false, lastTurnDouble: false, firstTurnSeconds: 90, turnSeconds: 60, revealSeconds: 12 };
const round1: Partial<TurfSettings> = { turns: 4, spots: 4, moveFee: 100, sizes: false, lastTurnDouble: false };
const round2: Partial<TurfSettings> = { turns: 4, spots: 5, moveFee: 100, events: true, sizes: false, lastTurnDouble: true };
const expert: Partial<TurfSettings> = { turns: 6, spots: 5, moveFee: 150, events: true, sizes: true, lastTurnDouble: true, firstTurnSeconds: 75, turnSeconds: 50, preview: false };

export const turfModule: GameModule<TurfState, TurfSettings> = {
  meta: {
    id: 'turf',
    name: 'Turf',
    tagline: 'Everyone opens a store on the same city map at once; every customer walks to the nearest store.',
    available: true,
    lineupLabel: 'City',
    presets: [
      { id: 'tutorial', name: 'Tutorial (practice)', description: '3 turns on a small map with 3 neighbourhoods. Moving is free. Nothing counts.', practice: true, settings: { ...D, ...tutorial } },
      { id: 'round1', name: 'Round 1: Location', description: '4 turns, 4 neighbourhoods. Your store stays put between turns; moving it costs $100.', practice: false, settings: { ...D, ...round1 } },
      { id: 'round2', name: 'Round 2: Shifting city', description: '4 turns, 5 neighbourhoods, $100 to move. From turn 2, one neighbourhood booms or slumps each turn (announced before anyone moves). The last turn counts double.', practice: false, settings: { ...D, ...round2 } },
      { id: 'expert', name: 'Expert', description: '6 turns, city events, store sizes (bigger stores reach farther but cost money every turn), $150 to move, shorter timers, no customer preview.', practice: false, settings: { ...D, ...expert } },
    ],
    settingsSchema: [
      { key: 'turns', label: 'Turns', type: 'number', min: 1, max: 12, step: 1, section: 'Structure' },
      { key: 'spots', label: 'Neighbourhoods on the map', type: 'number', min: 2, max: 6, step: 1, section: 'Structure', help: 'Hot spots of different sizes. A new map is drawn for every round.' },
      { key: 'customersPerPlayer', label: 'Customers per player', type: 'number', min: 100, max: 10000, step: 100, section: 'Structure', help: 'The map holds this many customers for every player in the round, so a fair share is the same with 8 or 20 players. Each customer is worth $1.' },
      { key: 'moveFee', label: 'Fee to move your store ($)', type: 'number', min: 0, max: 100000, step: 25, section: 'Rules', help: 'Charged in any turn your store ends somewhere new. 0 = moving is free.' },
      { key: 'events', label: 'City events', type: 'boolean', section: 'Rules', help: 'From turn 2, one neighbourhood booms (2.5×) or slumps (30%) each turn, announced before anyone moves.' },
      { key: 'sizes', label: 'Store sizes (Kiosk / Store / Flagship)', type: 'boolean', section: 'Rules', help: 'A Store reaches 1.2× as far as a kiosk, a Flagship 1.4×. They cost money every turn.' },
      { key: 'storeCost', label: 'Store cost per turn ($)', type: 'number', min: 0, max: 100000, step: 25, section: 'Rules' },
      { key: 'flagshipCost', label: 'Flagship cost per turn ($)', type: 'number', min: 0, max: 100000, step: 25, section: 'Rules' },
      { key: 'lastTurnDouble', label: 'Last turn counts double', type: 'boolean', section: 'Rules' },
      { key: 'preview', label: 'Show players a customer preview', type: 'boolean', section: 'Rules', help: 'Hovering a spot shows how many customers it would get if everyone else stayed where they were last turn.' },
      { key: 'firstTurnSeconds', label: 'First turn (s)', type: 'number', min: 10, max: 600, step: 5, section: 'Timing', help: 'Everyone can also press "I’m done"; when all have, the turn ends early.' },
      { key: 'turnSeconds', label: 'Later turns (s)', type: 'number', min: 10, max: 600, step: 5, section: 'Timing' },
      { key: 'revealSeconds', label: 'Results shown for (s)', type: 'number', min: 3, max: 120, step: 1, section: 'Timing' },
    ],
  },
  normalizeSettings: E.normalizeSettings,
  // everyone plays on one map
  lineupKeys: [],
  makeLineup(players) {
    return { groups: [players.slice()], labels: ['A'] };
  },
  create: ({ settings, lineup, names, seed, now }) => E.createState(settings, lineup, names, seed, now),
  tick: E.tick,
  action: (state, pid, action, now) => E.applyAction(state, pid, action as E.TurfAction, now),
  hostCommand: E.hostCommand,
  pause: E.pause,
  resume: E.resume,
  finishNow: (state) => E.finishNow(state),
  isFinished: (state) => state.status === 'finished',
  results: E.results,
  playerView: (state, pid) => E.playerView(state, pid),
  hostView: (state) => E.hostView(state),
  screenView: (state) => E.screenView(state),
};
