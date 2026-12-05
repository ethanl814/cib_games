import type { GameModule } from '../types.js';
import { groupLabels, makeGroups } from '../../grouping.js';
import * as E from './engine.js';
import type { PegSettings, PegState } from './engine.js';

const D = E.DEFAULT_SETTINGS;

const tutorial: Partial<PegSettings> = {
  maxEpisodes: 1,
  roundsPerEpisode: 3,
  policySeconds: 40,
  attackSeconds: 35,
  resultSeconds: 8,
  revealSeconds: 20,
};

const expert: Partial<PegSettings> = {
  roundsPerEpisode: 5,
  policySeconds: 20,
  attackSeconds: 20,
  sharpShare: 0.15,
  noisyNoise: 0.15,
  reservesPublic: false,
};

export const pegModule: GameModule<PegState, PegSettings> = {
  meta: {
    id: 'peg',
    name: 'The Peg',
    tagline: 'Attack a currency peg on noisy private signals; rotating central bank committees defend it.',
    available: true,
    lineupLabel: 'Committee',
    presets: [
      {
        id: 'tutorial',
        name: 'Tutorial: 1 episode (practice)',
        description: 'One episode (the first committee), 3 rounds, long phases. Everything else as Standard.',
        practice: true,
        settings: { ...D, ...tutorial },
      },
      {
        id: 'standard',
        name: 'Standard',
        description: 'One episode per committee (everyone serves once), 4 rounds each, 25 s policy / 25 s attack.',
        practice: false,
        settings: { ...D },
      },
      {
        id: 'expert',
        name: 'Expert',
        description: '5 rounds, faster phases, fewer sharp signals and noisier noisy ones, reserves kept secret until the episode ends.',
        practice: false,
        settings: { ...D, ...expert },
      },
    ],
    settingsSchema: [
      { key: 'committeeSize', label: 'Committee size', type: 'number', min: 1, max: 8, step: 1, section: 'Structure', help: 'Players are split into committees of about this size; each committee runs one episode while everyone else speculates.' },
      { key: 'maxEpisodes', label: 'Max episodes (0 = one per committee)', type: 'number', min: 0, max: 50, step: 1, section: 'Structure', help: 'Use 0 for scored rounds so everyone serves once. Fewer episodes means some players never serve.' },
      { key: 'roundsPerEpisode', label: 'Rounds per episode', type: 'number', min: 1, max: 12, step: 1, section: 'Structure' },
      { key: 'policySeconds', label: 'Policy phase (seconds)', type: 'number', min: 5, max: 300, step: 1, section: 'Timing' },
      { key: 'attackSeconds', label: 'Attack phase (seconds)', type: 'number', min: 5, max: 300, step: 1, section: 'Timing' },
      { key: 'resultSeconds', label: 'Result display (seconds)', type: 'number', min: 2, max: 120, step: 1, section: 'Timing' },
      { key: 'revealSeconds', label: 'End-of-episode reveal (seconds)', type: 'number', min: 3, max: 300, step: 1, section: 'Timing' },
      { key: 'thetaMin', label: 'Peg strength θ: min', type: 'number', min: 0, max: 1, step: 0.05, section: 'Peg & signals', help: 'θ = share of all speculators’ capacity needed to break the peg. Drawn uniformly each episode.' },
      { key: 'thetaMax', label: 'Peg strength θ: max', type: 'number', min: 0, max: 1, step: 0.05, section: 'Peg & signals' },
      { key: 'sharpShare', label: 'Share of speculators with a sharp signal', type: 'number', min: 0, max: 1, step: 0.05, section: 'Peg & signals' },
      { key: 'sharpNoise', label: 'Sharp signal noise (s.d.)', type: 'number', min: 0, max: 1, step: 0.01, section: 'Peg & signals' },
      { key: 'noisyNoise', label: 'Noisy signal noise (s.d.)', type: 'number', min: 0, max: 1, step: 0.01, section: 'Peg & signals' },
      { key: 'capacity', label: 'Speculator capacity per round ($)', type: 'number', min: 1, max: 1e7, step: 100, section: 'Payoffs' },
      { key: 'devaluation', label: 'Devaluation if the peg breaks', type: 'number', min: 0.01, max: 5, step: 0.01, section: 'Payoffs', help: 'An attack of size a earns a × capacity × (devaluation − rate) if the peg breaks, and loses a × capacity × rate if it holds.' },
      { key: 'baseRate', label: 'Base interest rate (%)', type: 'number', min: 0, max: 100, step: 1, section: 'Committee tools' },
      { key: 'maxRate', label: 'Max interest rate (%)', type: 'number', min: 0, max: 100, step: 1, section: 'Committee tools' },
      { key: 'reserves', label: 'Reserves per episode (strength units)', type: 'number', min: 0, max: 2, step: 0.05, section: 'Committee tools', help: 'Reserves deployed in a round add to θ for that round only, and are used up.' },
      { key: 'reservesPublic', label: 'Reserves are public', type: 'boolean', section: 'Committee tools' },
      { key: 'statementAllowed', label: 'Allow one public statement per episode', type: 'boolean', section: 'Committee tools' },
      { key: 'committeeSeesFlow', label: 'Committee sees live attack flow', type: 'boolean', section: 'Committee tools' },
      { key: 'rateCost', label: 'Rate cost ($ per point above base, per round)', type: 'number', min: 0, max: 1e6, step: 5, section: 'Committee scoring' },
      { key: 'reserveCost', label: 'Reserve cost ($ per 1.0 of strength)', type: 'number', min: 0, max: 1e7, step: 100, section: 'Committee scoring' },
      { key: 'survivalBonus', label: 'Survival bonus ($)', type: 'number', min: 0, max: 1e7, step: 100, section: 'Committee scoring' },
      { key: 'breakPenalty', label: 'Break penalty ($)', type: 'number', min: 0, max: 1e7, step: 100, section: 'Committee scoring' },
      { key: 'earlyDevalPenalty', label: 'Early devaluation penalty ($)', type: 'number', min: 0, max: 1e7, step: 100, section: 'Committee scoring' },
      { key: 'strengthScaled', label: 'Scale outcomes by θ (judge committees against their hand)', type: 'boolean', section: 'Committee scoring', help: 'On: survival pays bonus × (1 − θ); breaking costs penalty × θ; devaluing costs penalty × θ. Holding a weak peg is heroic; losing a strong one is a disgrace.' },
    ],
  },
  normalizeSettings: E.normalizeSettings,
  lineupKeys: ['committeeSize'],
  makeLineup(players, settings, pairCounts, rng) {
    const groups = makeGroups(players, settings.committeeSize, pairCounts, rng);
    return { groups, labels: groupLabels(groups.length) };
  },
  create: ({ settings, lineup, names, seed, now }) => E.createState(settings, lineup, names, seed, now),
  tick: E.tick,
  action: (state, pid, action, now) => E.applyAction(state, pid, action as E.PegAction, now),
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
