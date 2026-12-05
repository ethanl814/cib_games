import type { GameModule } from '../types.js';
import { groupLabels, makeGroups } from '../../grouping.js';
import * as E from './engine.js';
import type { CartelSettings, CartelState } from './engine.js';

const D = E.DEFAULT_SETTINGS;

const tutorial: Partial<CartelSettings> = {
  periodSeconds: 20,
  minPeriods: 8,
  maxPeriods: 8,
  showPeriodCount: true,
  showRivalQuotes: true,
  demandShocks: false,
  newsProb: 0,
  leniency: false,
  auditProb: 0,
};

const standard: Partial<CartelSettings> = {};

const leniency: Partial<CartelSettings> = {
  leniency: true,
  auditProb: 0.05,
  newsProb: 0.15,
};

const expert: Partial<CartelSettings> = {
  periodSeconds: 12,
  ordersPerMM: 4,
  demandPersistence: 0.85,
  newsProb: 0.15,
  newsVisibility: 'never',
  leniency: true,
  auditProb: 0.06,
};

export const cartelModule: GameModule<CartelState, CartelSettings> = {
  meta: {
    id: 'cartel',
    name: 'Spread Cartel',
    tagline: 'Collude on wide spreads, catch the cheaters, survive the regulator.',
    available: true,
    lineupLabel: 'Group',
    presets: [
      {
        id: 'tutorial',
        name: 'Tutorial (practice)',
        description: '8 periods, rivals’ quotes visible, no demand shocks, no news, no regulator.',
        practice: true,
        settings: { ...D, ...tutorial },
      },
      {
        id: 'standard',
        name: 'Round 1: Standard',
        description: 'Quotes hidden, hidden round length (16-22), demand shocks, occasional news revealed after the fact.',
        practice: false,
        settings: { ...D, ...standard },
      },
      {
        id: 'leniency',
        name: 'Round 2: Leniency',
        description: 'Standard plus random regulator audits and a leniency program: first to report gets immunity and a reward.',
        practice: false,
        settings: { ...D, ...leniency },
      },
      {
        id: 'expert',
        name: 'Expert',
        description: 'Thinner flow (noisier monitoring), news never revealed, faster periods, audits and leniency.',
        practice: false,
        settings: { ...D, ...expert },
      },
    ],
    settingsSchema: [
      { key: 'groupSize', label: 'Target group size', type: 'number', min: 2, max: 8, step: 1, section: 'Structure', help: 'Groups are as even as possible around this size.' },
      { key: 'periodSeconds', label: 'Seconds per period', type: 'number', min: 3, max: 120, step: 1, section: 'Structure' },
      { key: 'minPeriods', label: 'Min periods', type: 'number', min: 1, max: 200, step: 1, section: 'Structure', help: 'Actual length is random between min and max, so nobody can plan an end-game.' },
      { key: 'maxPeriods', label: 'Max periods', type: 'number', min: 1, max: 200, step: 1, section: 'Structure' },
      { key: 'showPeriodCount', label: 'Tell players the round length', type: 'boolean', section: 'Structure' },
      { key: 'maxWidth', label: 'Widest quote (ticks)', type: 'number', min: 2, max: 20, step: 1, section: 'Market' },
      { key: 'startWidth', label: 'Starting quote (ticks)', type: 'number', min: 1, max: 20, step: 1, section: 'Market', help: 'Everyone’s resting quote at period 1.' },
      { key: 'ordersPerMM', label: 'Customer orders per MM per period (at 1 tick)', type: 'number', min: 0.5, max: 50, step: 0.5, section: 'Market', help: 'Scaled by group size, so per-player flow is the same in every group. Lower = noisier fills = harder to spot cheating.' },
      { key: 'elasticity', label: 'Demand elasticity', type: 'number', min: 0, max: 2, step: 0.05, section: 'Market', help: 'Orders fall by exp(-elasticity x (best quote - 1)). The joint-profit-maximizing quote is about 1/elasticity ticks.' },
      { key: 'tickValue', label: '$ per tick', type: 'number', min: 1, max: 1000, step: 1, section: 'Market' },
      { key: 'demandShocks', label: 'Hidden demand regimes (slow / normal / busy)', type: 'boolean', section: 'Market' },
      { key: 'demandPersistence', label: 'Regime persistence', type: 'number', min: 0, max: 1, step: 0.05, section: 'Market', help: 'Chance the regime stays the same next period.' },
      { key: 'newsProb', label: 'News probability per period', type: 'number', min: 0, max: 1, step: 0.01, section: 'Toxic flow' },
      { key: 'toxicPerMM', label: 'Informed orders per MM in a news period', type: 'number', min: 0, max: 50, step: 0.5, section: 'Toxic flow' },
      { key: 'jumpTicks', label: 'Price jump on news (ticks)', type: 'number', min: 1, max: 40, step: 1, section: 'Toxic flow', help: 'An informed fill costs (jump - your width) ticks. Quotes at or above the jump get no informed flow.' },
      {
        key: 'newsVisibility',
        label: 'When players learn about news',
        type: 'select',
        section: 'Toxic flow',
        options: [
          { value: 'before', label: 'Announced at the start of the period' },
          { value: 'after', label: 'Revealed after the period' },
          { value: 'never', label: 'Never (only your own adverse fills)' },
        ],
      },
      { key: 'showRivalQuotes', label: 'Show rivals’ quotes (practice only!)', type: 'boolean', section: 'Information' },
      { key: 'showGroupVolume', label: 'Show total group volume each period', type: 'boolean', section: 'Information', help: 'Makes undercutting much easier to detect.' },
      { key: 'chat', label: 'Group chat', type: 'boolean', section: 'Information' },
      { key: 'leniency', label: 'Leniency program (report button)', type: 'boolean', section: 'Regulator' },
      { key: 'auditProb', label: 'Audit probability per group per period', type: 'number', min: 0, max: 1, step: 0.01, section: 'Regulator' },
      { key: 'evidenceWindow', label: 'Evidence window (non-news periods)', type: 'number', min: 1, max: 50, step: 1, section: 'Regulator' },
      { key: 'evidenceThreshold', label: 'Cartel threshold: avg best quote >=', type: 'number', min: 1, max: 20, step: 0.1, section: 'Regulator', help: 'The regulator looks at the best (tightest) quote customers got.' },
      { key: 'fineMultiple', label: 'Fine = this x excess profit', type: 'number', min: 0, max: 20, step: 0.1, section: 'Regulator', help: 'Excess profit = what you earned above a 1-tick margin since the last conviction.' },
      { key: 'rewardShare', label: 'Reporter reward (share of fines)', type: 'number', min: 0, max: 5, step: 0.05, section: 'Regulator' },
      { key: 'falseReportPenalty', label: 'Penalty for a rejected report ($)', type: 'number', min: 0, max: 100000, step: 10, section: 'Regulator' },
      { key: 'reportCooldown', label: 'Report cooldown (periods)', type: 'number', min: 0, max: 50, step: 1, section: 'Regulator' },
    ],
  },
  normalizeSettings: E.normalizeSettings,
  makeLineup(players, settings, pairCounts, rng) {
    const groups = makeGroups(players, settings.groupSize, pairCounts, rng);
    return { groups, labels: groupLabels(groups.length) };
  },
  create: ({ settings, lineup, names, seed, now }) => E.createState(settings, lineup, names, seed, now),
  tick: E.tick,
  action: (state, pid, action, now) => E.applyAction(state, pid, action as E.CartelAction, now),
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
