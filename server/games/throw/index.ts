import type { GameModule } from '../types.js';
import { groupLabels, makeGroupsBySizes, tableSizes } from '../../grouping.js';
import * as E from './engine.js';
import type { ThrowSettings, ThrowState } from './engine.js';

const D = E.DEFAULT_SETTINGS;

const tutorial: Partial<ThrowSettings> = { hands: 2, tradeSeconds: 75, decideSeconds: 25, drawTradeSeconds: 30, ownShortLimit: 0, ownerBonus: 0, form4: 'off', houseMM: true };
const block1: Partial<ThrowSettings> = { hands: 2, ownShortLimit: 0, ownerBonus: 0 };
// Owner bonus is in dollars; a contract pays $100. Throwing beats honest play exactly when you are
// short more than bonus/100 contracts of your own seat (see docs/games/throw.md), so 300 means
// "throwing only pays once you're short 4 or more".
const block2: Partial<ThrowSettings> = { hands: 2, ownShortLimit: D.maxPosition, ownerBonus: 300 };
const block3: Partial<ThrowSettings> = { ...block2, form4: 'phase', ownerBonus: 200 };
const expert: Partial<ThrowSettings> = { hands: 3, tradeSeconds: 50, decideSeconds: 15, drawTradeSeconds: 20, houseMM: false, ownShortLimit: D.maxPosition, ownerBonus: 250, form4: 'phase' };

export const throwModule: GameModule<ThrowState, ThrowSettings> = {
  meta: {
    id: 'throw',
    name: 'Throw',
    tagline: 'The dice game: trade on which seat wins the hand, while each seat’s owner secretly controls its rolls.',
    available: true,
    lineupLabel: 'Table',
    presets: [
      { id: 'tutorial', name: 'Tutorial (practice)', description: '2 hands, long trading windows, no shorting your own seat, no owner bonus, house market maker on.', practice: true, settings: { ...D, ...tutorial } },
      { id: 'block1', name: 'Block 1: Honest seats', description: '2 hands. You cannot be short your own seat, so nobody can profit from throwing. Learn to price and to read the order flow.', practice: false, settings: { ...D, ...block1 } },
      { id: 'block2', name: 'Block 2: Throwing allowed', description: '2 hands. You may short your own seat (up to 10). The winning seat’s owner gets a $300 bonus, so throwing pays only from a short of 4+.', practice: false, settings: { ...D, ...block2 } },
      { id: 'block3', name: 'Block 3: Form 4', description: 'Block 2, plus every owner’s position in their own seat is published after each trading window. Bonus $200.', practice: false, settings: { ...D, ...block3 } },
      { id: 'expert', name: 'Expert', description: 'Faster windows, no house market maker (all liquidity is yours), throwing allowed, Form 4 on, bonus $250.', practice: false, settings: { ...D, ...expert } },
    ],
    settingsSchema: [
      { key: 'seats', label: 'Seats per table', type: 'number', min: 4, max: 6, step: 1, section: 'Structure', help: 'Players are spread over as few tables as possible; empty seats are played by the house (rolls while under the house line, never trades).' },
      { key: 'hands', label: 'Hands this round', type: 'number', min: 1, max: 20, step: 1, section: 'Structure' },
      { key: 'maxDraws', label: 'Roll rounds (max extra dice per seat)', type: 'number', min: 1, max: 4, step: 1, section: 'Structure' },
      { key: 'houseRollBelow', label: 'House rule: roll while total is under', type: 'number', min: 4, max: 36, step: 1, section: 'Structure', help: 'Used by house seats and by owners who don’t choose.' },
      {
        key: 'dealMode',
        label: 'Dealing',
        type: 'select',
        section: 'Structure',
        help: 'Duplicate is only for when tables cannot talk to each other: players at different tables could compare secret dice.',
        options: [
          { value: 'separate', label: 'Separate dice per table (default)' },
          { value: 'duplicate', label: 'Duplicate: every table gets the same dice' },
        ],
      },
      { key: 'tradeSeconds', label: 'Opening trade (s)', type: 'number', min: 5, max: 300, step: 5, section: 'Timing' },
      { key: 'decideSeconds', label: 'Roll/stop decision (s)', type: 'number', min: 3, max: 120, step: 1, section: 'Timing', help: 'Trading stays open while owners decide.' },
      { key: 'drawTradeSeconds', label: 'Trading after each roll (s)', type: 'number', min: 3, max: 300, step: 1, section: 'Timing' },
      { key: 'revealSeconds', label: 'Reveal (s)', type: 'number', min: 3, max: 120, step: 1, section: 'Timing' },
      { key: 'maxPosition', label: 'Position limit per contract', type: 'number', min: 1, max: 100, step: 1, section: 'Trading', help: 'Long or short, counting resting orders.' },
      { key: 'maxOrderQty', label: 'Max contracts per order', type: 'number', min: 1, max: 100, step: 1, section: 'Trading' },
      { key: 'ownShortLimit', label: 'How short you may be your OWN seat', type: 'number', min: 0, max: 100, step: 1, section: 'Throwing', help: '0 = never, so nobody profits from throwing.' },
      { key: 'ownerBonus', label: 'Owner bonus if your seat wins ($)', type: 'number', min: 0, max: 100000, step: 50, section: 'Throwing', help: 'A contract pays $100. Throwing beats playing honestly exactly when you are short more than bonus/100 contracts of your own seat.' },
      {
        key: 'form4',
        label: 'Form 4 disclosure',
        type: 'select',
        section: 'Throwing',
        options: [
          { value: 'off', label: 'Off (owners’ positions revealed only at the end of the hand)' },
          { value: 'phase', label: 'Publish owners’ own-seat positions after every trading window' },
        ],
      },
      { key: 'announceBusts', label: 'Announce busts immediately', type: 'boolean', section: 'Throwing', help: 'Off: only the owner knows; a bust seat looks like any other and can keep rolling.' },
      { key: 'houseMM', label: 'House market maker', type: 'boolean', section: 'House', help: 'Quotes every contract around a fair value computed from the face-up dice only. Easy liquidity; the sharp players pick it off.' },
      { key: 'houseSpread', label: 'House spread (price points)', type: 'number', min: 2, max: 60, step: 1, section: 'House' },
      { key: 'houseSize', label: 'House size per side', type: 'number', min: 1, max: 50, step: 1, section: 'House' },
      { key: 'mcSims', label: 'Fair-value simulations', type: 'number', min: 200, max: 20000, step: 100, section: 'House' },
      { key: 'duplicateScoring', label: 'Duplicate scoring (duplicate dice, 2+ tables)', type: 'boolean', section: 'Scoring', help: 'Only with duplicate dice: each hand, compare your P&L with everyone who held the same seat (same dice) at another table. Otherwise score = P&L.' },
    ],
  },
  normalizeSettings: E.normalizeSettings,
  lineupKeys: ['seats'],
  makeLineup(players, settings, pairCounts, rng) {
    const groups = makeGroupsBySizes(players, tableSizes(players.length, settings.seats), pairCounts, rng);
    return { groups, labels: groupLabels(groups.length) };
  },
  create: ({ settings, lineup, names, seed, now }) => E.createState(settings, lineup, names, seed, now),
  tick: E.tick,
  action: (state, pid, action, now) => E.applyAction(state, pid, action as E.ThrowAction, now),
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
