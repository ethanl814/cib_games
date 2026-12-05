// Spread Cartel: market makers in small groups secretly choose how wide to quote each period.
// Customer orders go to the tightest quote; you only ever see your own fills.
// See docs/games/spread-cartel.md for the rules as players see them.

import type { Lineup, PlayerId, PlayerResult } from '../../../shared/types.js';
import { type RngState, makeRng, poissonInv, rand, randInt } from '../../rng.js';

export type NewsVisibility = 'before' | 'after' | 'never';

export interface CartelSettings {
  groupSize: number;
  periodSeconds: number;
  minPeriods: number;
  maxPeriods: number;
  showPeriodCount: boolean;
  maxWidth: number;
  startWidth: number;
  ordersPerMM: number;
  elasticity: number;
  tickValue: number;
  demandShocks: boolean;
  demandPersistence: number;
  newsProb: number;
  toxicPerMM: number;
  jumpTicks: number;
  newsVisibility: NewsVisibility;
  showRivalQuotes: boolean;
  showGroupVolume: boolean;
  chat: boolean;
  leniency: boolean;
  auditProb: number;
  evidenceWindow: number;
  evidenceThreshold: number;
  fineMultiple: number;
  rewardShare: number;
  falseReportPenalty: number;
  reportCooldown: number;
}

export const DEFAULT_SETTINGS: CartelSettings = {
  groupSize: 4,
  periodSeconds: 15,
  minPeriods: 16,
  maxPeriods: 22,
  showPeriodCount: false,
  maxWidth: 8,
  startWidth: 5,
  ordersPerMM: 6,
  elasticity: 0.25,
  tickValue: 10,
  demandShocks: true,
  demandPersistence: 0.8,
  newsProb: 0.1,
  toxicPerMM: 1.5,
  jumpTicks: 6,
  newsVisibility: 'after',
  showRivalQuotes: false,
  showGroupVolume: false,
  chat: true,
  leniency: false,
  auditProb: 0,
  evidenceWindow: 4,
  evidenceThreshold: 2.5,
  fineMultiple: 2,
  rewardShare: 0.5,
  falseReportPenalty: 100,
  reportCooldown: 3,
};

/** Hidden demand regimes: slow, normal, busy. */
export const DEMAND_LEVELS = [0.5, 1, 1.5];
export const FIRST_PERIOD_BONUS_MS = 5000;
const MAX_CHAT = 150;
const MAX_EVENTS = 200;

export interface Fill {
  normal: number;
  toxic: number;
}

export interface PeriodRecord {
  period: number;
  widths: Record<PlayerId, number>;
  wMin: number;
  demand: number;
  news: boolean;
  normalOrders: number;
  toxicOrders: number;
  fills: Record<PlayerId, Fill>;
  pnl: Record<PlayerId, number>;
  audit: null | { evidence: number | null; convicted: boolean };
}

export interface ChatMsg {
  id: number;
  playerId: PlayerId;
  name: string;
  text: string;
  at: number;
  period: number;
}

export type EventKind = 'news' | 'audit-clean' | 'audit-convicted' | 'report-success' | 'report-rejected';

export interface CartelEvent {
  id: number;
  period: number;
  at: number;
  /** 'all' = public to the room; a number = only that group (and the host) sees it. */
  scope: 'all' | number;
  kind: EventKind;
  text: string;
}

export interface CartelGroup {
  index: number;
  label: string;
  members: PlayerId[];
  rng: RngState;
  quotes: Record<PlayerId, number>;
  history: PeriodRecord[];
  pnl: Record<PlayerId, number>; // net: trading + rewards - fines
  tradingPnl: Record<PlayerId, number>;
  fines: Record<PlayerId, number>;
  rewards: Record<PlayerId, number>;
  /** Profit earned above the 1-tick competitive margin since the last conviction: the fine base. */
  tally: Record<PlayerId, number>;
  evidenceSince: number;
  convictions: number;
  reportCooldownUntil: Record<PlayerId, number>;
  chat: ChatMsg[];
  lastChatAt: Record<PlayerId, number>;
}

export interface CartelState {
  settings: CartelSettings;
  seed: number;
  status: 'running' | 'paused' | 'finished';
  /** The period currently being quoted (1-based). Periods < period are resolved. */
  period: number;
  totalPeriods: number;
  periodEndsAt: number | null;
  pausedRemainingMs: number | null;
  /** Common random numbers: every group faces the same market, period by period. */
  market: { demand: number[]; news: boolean[]; u: number[]; v: number[] };
  groups: CartelGroup[];
  playerGroup: Record<PlayerId, number>;
  names: Record<PlayerId, string>;
  events: CartelEvent[];
  nextId: number;
  endedEarly: boolean;
}

// ---------------------------------------------------------------- setup

export function normalizeSettings(raw: Record<string, unknown>): CartelSettings {
  const s: Record<string, unknown> = { ...DEFAULT_SETTINGS, ...raw };
  const num = (k: keyof CartelSettings, lo: number, hi: number, int = false) => {
    let v = Number(s[k]);
    if (!Number.isFinite(v)) v = DEFAULT_SETTINGS[k] as number;
    v = Math.min(hi, Math.max(lo, v));
    return int ? Math.round(v) : v;
  };
  const bool = (k: keyof CartelSettings) => s[k] === true || s[k] === 'true';
  const out: CartelSettings = {
    groupSize: num('groupSize', 2, 8, true),
    periodSeconds: num('periodSeconds', 3, 120, true),
    minPeriods: num('minPeriods', 1, 200, true),
    maxPeriods: num('maxPeriods', 1, 200, true),
    showPeriodCount: bool('showPeriodCount'),
    maxWidth: num('maxWidth', 2, 20, true),
    startWidth: num('startWidth', 1, 20, true),
    ordersPerMM: num('ordersPerMM', 0.5, 50),
    elasticity: num('elasticity', 0, 2),
    tickValue: num('tickValue', 1, 1000),
    demandShocks: bool('demandShocks'),
    demandPersistence: num('demandPersistence', 0, 1),
    newsProb: num('newsProb', 0, 1),
    toxicPerMM: num('toxicPerMM', 0, 50),
    jumpTicks: num('jumpTicks', 1, 40, true),
    newsVisibility: (['before', 'after', 'never'].includes(String(s.newsVisibility)) ? s.newsVisibility : 'after') as NewsVisibility,
    showRivalQuotes: bool('showRivalQuotes'),
    showGroupVolume: bool('showGroupVolume'),
    chat: bool('chat'),
    leniency: bool('leniency'),
    auditProb: num('auditProb', 0, 1),
    evidenceWindow: num('evidenceWindow', 1, 50, true),
    evidenceThreshold: num('evidenceThreshold', 1, 20),
    fineMultiple: num('fineMultiple', 0, 20),
    rewardShare: num('rewardShare', 0, 5),
    falseReportPenalty: num('falseReportPenalty', 0, 1e6),
    reportCooldown: num('reportCooldown', 0, 50, true),
  };
  if (out.maxPeriods < out.minPeriods) out.maxPeriods = out.minPeriods;
  out.startWidth = Math.min(out.startWidth, out.maxWidth);
  return out;
}

export function createState(settings: CartelSettings, lineup: Lineup, names: Record<PlayerId, string>, seed: number, now: number): CartelState {
  const mrng = makeRng(seed);
  const totalPeriods = randInt(mrng, settings.minPeriods, settings.maxPeriods);
  const market = { demand: [] as number[], news: [] as boolean[], u: [] as number[], v: [] as number[] };
  let regime = 1;
  for (let p = 0; p < totalPeriods; p++) {
    if (settings.demandShocks && p > 0 && rand(mrng) >= settings.demandPersistence) {
      const others = [0, 1, 2].filter((r) => r !== regime);
      regime = others[Math.floor(rand(mrng) * others.length)];
    }
    market.demand.push(settings.demandShocks ? DEMAND_LEVELS[regime] : 1);
    market.news.push(rand(mrng) < settings.newsProb);
    market.u.push(rand(mrng));
    market.v.push(rand(mrng));
  }

  const playerGroup: Record<PlayerId, number> = {};
  const groups: CartelGroup[] = lineup.groups.map((members, index) => {
    const zero = () => Object.fromEntries(members.map((m) => [m, 0]));
    for (const m of members) playerGroup[m] = index;
    return {
      index,
      label: lineup.labels[index] ?? String(index + 1),
      members: members.slice(),
      rng: makeRng((seed ^ Math.imul(index + 1, 0x9e3779b1)) >>> 0),
      quotes: Object.fromEntries(members.map((m) => [m, settings.startWidth])),
      history: [],
      pnl: zero(),
      tradingPnl: zero(),
      fines: zero(),
      rewards: zero(),
      tally: zero(),
      evidenceSince: 0,
      convictions: 0,
      reportCooldownUntil: zero(),
      chat: [],
      lastChatAt: zero(),
    };
  });

  const state: CartelState = {
    settings,
    seed,
    status: 'running',
    period: 1,
    totalPeriods,
    periodEndsAt: now + settings.periodSeconds * 1000 + FIRST_PERIOD_BONUS_MS,
    pausedRemainingMs: null,
    market,
    groups,
    playerGroup,
    names: { ...names },
    events: [],
    nextId: 1,
    endedEarly: false,
  };
  announceNewsIfVisible(state, now);
  return state;
}

// ---------------------------------------------------------------- helpers

function pushEvent(state: CartelState, ev: Omit<CartelEvent, 'id'>): void {
  state.events.push({ ...ev, id: state.nextId++ });
  if (state.events.length > MAX_EVENTS) state.events.splice(0, state.events.length - MAX_EVENTS);
}

function announceNewsIfVisible(state: CartelState, now: number): void {
  if (state.settings.newsVisibility === 'before' && state.market.news[state.period - 1]) {
    pushEvent(state, {
      period: state.period,
      at: now,
      scope: 'all',
      kind: 'news',
      text: `News is out: informed traders are active in period ${state.period}.`,
    });
  }
}

/** Average best quote over the recent non-news periods since the last conviction, or null if too little data. */
export function evidence(state: CartelState, g: CartelGroup): number | null {
  const relevant = g.history.filter((h) => h.period > g.evidenceSince && !h.news);
  const window = relevant.slice(-state.settings.evidenceWindow);
  if (window.length < Math.min(2, state.settings.evidenceWindow)) return null;
  return window.reduce((a, h) => a + h.wMin, 0) / window.length;
}

/** Fine everyone in the group except the reporter; evidence and fine tallies restart after `sincePeriod`. */
function convict(state: CartelState, g: CartelGroup, reporter: PlayerId | null, sincePeriod: number): { fines: Record<PlayerId, number>; reward: number } {
  const fines: Record<PlayerId, number> = {};
  let total = 0;
  for (const m of g.members) {
    if (m === reporter) continue;
    const fine = Math.round(state.settings.fineMultiple * g.tally[m]);
    if (fine > 0) {
      fines[m] = fine;
      g.fines[m] += fine;
      g.pnl[m] -= fine;
      total += fine;
    }
  }
  let reward = 0;
  if (reporter) {
    reward = Math.round(state.settings.rewardShare * total);
    g.rewards[reporter] += reward;
    g.pnl[reporter] += reward;
  }
  for (const m of g.members) g.tally[m] = 0;
  g.evidenceSince = sincePeriod;
  g.convictions++;
  return { fines, reward };
}

function fmtMoney(n: number): string {
  return `$${Math.round(n).toLocaleString('en-US')}`;
}

// ---------------------------------------------------------------- period resolution

export function resolvePeriod(state: CartelState, now: number): void {
  const s = state.settings;
  const p = state.period;
  const idx = p - 1;
  const demand = state.market.demand[idx];
  const news = state.market.news[idx];

  for (const g of state.groups) {
    const G = g.members.length;
    if (G === 0) continue;
    const widths: Record<PlayerId, number> = { ...g.quotes };
    const wMin = Math.min(...g.members.map((m) => widths[m]));
    const winners = g.members.filter((m) => widths[m] === wMin);

    const normalOrders = poissonInv(state.market.u[idx], s.ordersPerMM * G * demand * Math.exp(-s.elasticity * (wMin - 1)));
    const toxicOrders = news && wMin < s.jumpTicks ? poissonInv(state.market.v[idx], s.toxicPerMM * G) : 0;

    const fills: Record<PlayerId, Fill> = Object.fromEntries(g.members.map((m) => [m, { normal: 0, toxic: 0 }]));
    for (let i = 0; i < normalOrders; i++) fills[winners[Math.floor(rand(g.rng) * winners.length)]].normal++;
    for (let i = 0; i < toxicOrders; i++) fills[winners[Math.floor(rand(g.rng) * winners.length)]].toxic++;

    const pnl: Record<PlayerId, number> = {};
    for (const m of g.members) {
      const w = widths[m];
      const f = fills[m];
      const ticks = w * f.normal + (w - s.jumpTicks) * f.toxic;
      pnl[m] = ticks * s.tickValue;
      g.tradingPnl[m] += pnl[m];
      g.pnl[m] += pnl[m];
      g.tally[m] += (w - 1) * (f.normal + f.toxic) * s.tickValue;
    }

    const rec: PeriodRecord = { period: p, widths, wMin, demand, news, normalOrders, toxicOrders, fills, pnl, audit: null };
    g.history.push(rec);

    if (s.auditProb > 0 && rand(g.rng) < s.auditProb) {
      const ev = evidence(state, g);
      const convicted = ev !== null && ev >= s.evidenceThreshold;
      rec.audit = { evidence: ev, convicted };
      if (convicted) {
        const { fines } = convict(state, g, null, p);
        const total = Object.values(fines).reduce((a, b) => a + b, 0);
        pushEvent(state, {
          period: p,
          at: now,
          scope: 'all',
          kind: 'audit-convicted',
          text: `Regulator audit: Group ${g.label} found quoting a cartel spread (avg best quote ${ev!.toFixed(1)} ticks). Fines: ${fmtMoney(total)}.`,
        });
      } else {
        pushEvent(state, {
          period: p,
          at: now,
          scope: 'all',
          kind: 'audit-clean',
          text: `Regulator audit: Group ${g.label} came back clean.`,
        });
      }
    }
  }

  if (news && s.newsVisibility === 'after') {
    pushEvent(state, { period: p, at: now, scope: 'all', kind: 'news', text: `Period ${p} had news: informed traders were active.` });
  }

  if (p >= state.totalPeriods) {
    state.status = 'finished';
    state.periodEndsAt = null;
    state.period = p + 1;
    return;
  }
  state.period = p + 1;
  state.periodEndsAt = now + s.periodSeconds * 1000;
  announceNewsIfVisible(state, now);
}

export function tick(state: CartelState, now: number): boolean {
  if (state.status !== 'running' || state.periodEndsAt === null) return false;
  if (now < state.periodEndsAt) return false;
  resolvePeriod(state, now);
  return true;
}

// ---------------------------------------------------------------- player actions

export type CartelAction = { type: 'quote'; width: number } | { type: 'chat'; text: string } | { type: 'report' };

export function applyAction(state: CartelState, pid: PlayerId, action: CartelAction, now: number): { ok: boolean; error?: string } {
  const gi = state.playerGroup[pid];
  if (gi === undefined) return { ok: false, error: 'You are not in this round.' };
  const g = state.groups[gi];
  const s = state.settings;
  if (state.status === 'finished') return { ok: false, error: 'The round is over.' };

  switch (action?.type) {
    case 'quote': {
      const w = Number(action.width);
      if (!Number.isInteger(w) || w < 1 || w > s.maxWidth) return { ok: false, error: `Width must be 1-${s.maxWidth}.` };
      g.quotes[pid] = w;
      return { ok: true };
    }
    case 'chat': {
      if (!s.chat) return { ok: false, error: 'Chat is off this round.' };
      const text = String(action.text ?? '').trim().slice(0, 240);
      if (!text) return { ok: false, error: 'Empty message.' };
      if (now - (g.lastChatAt[pid] ?? 0) < 400) return { ok: false, error: 'Slow down.' };
      g.lastChatAt[pid] = now;
      g.chat.push({ id: state.nextId++, playerId: pid, name: state.names[pid] ?? '?', text, at: now, period: state.period });
      if (g.chat.length > MAX_CHAT) g.chat.splice(0, g.chat.length - MAX_CHAT);
      return { ok: true };
    }
    case 'report': {
      if (!s.leniency) return { ok: false, error: 'There is no leniency program this round.' };
      if (state.status !== 'running') return { ok: false, error: 'The round is paused.' };
      if (state.period < (g.reportCooldownUntil[pid] ?? 0)) return { ok: false, error: 'You reported recently. Wait a few periods.' };
      g.reportCooldownUntil[pid] = state.period + s.reportCooldown;
      const ev = evidence(state, g);
      if (ev !== null && ev >= s.evidenceThreshold) {
        const { fines, reward } = convict(state, g, pid, state.period - 1);
        const total = Object.values(fines).reduce((a, b) => a + b, 0);
        pushEvent(state, {
          period: state.period,
          at: now,
          scope: 'all',
          kind: 'report-success',
          text: `${state.names[pid]} reported the Group ${g.label} cartel. Fines: ${fmtMoney(total)}; ${state.names[pid]} gets immunity and ${fmtMoney(reward)}.`,
        });
      } else {
        g.pnl[pid] -= s.falseReportPenalty;
        g.fines[pid] += s.falseReportPenalty;
        pushEvent(state, {
          period: state.period,
          at: now,
          scope: g.index,
          kind: 'report-rejected',
          text: `Someone in your group reported a cartel, but the regulator found too little evidence. (The reporter paid ${fmtMoney(s.falseReportPenalty)}.)`,
        });
      }
      return { ok: true };
    }
    default:
      return { ok: false, error: 'Unknown action.' };
  }
}

// ---------------------------------------------------------------- control

export function pause(state: CartelState, now: number): void {
  if (state.status !== 'running') return;
  state.pausedRemainingMs = Math.max(0, (state.periodEndsAt ?? now) - now);
  state.periodEndsAt = null;
  state.status = 'paused';
}

export function resume(state: CartelState, now: number): void {
  if (state.status !== 'paused') return;
  state.periodEndsAt = now + Math.max(state.pausedRemainingMs ?? 0, 3000);
  state.pausedRemainingMs = null;
  state.status = 'running';
}

export function finishNow(state: CartelState): void {
  if (state.status === 'finished') return;
  state.status = 'finished';
  state.periodEndsAt = null;
  state.pausedRemainingMs = null;
  state.endedEarly = true;
}

export function hostCommand(state: CartelState, cmd: string, args: unknown, now: number): { ok: boolean; error?: string } {
  switch (cmd) {
    case 'advance':
      if (state.status === 'finished') return { ok: false, error: 'Round is over.' };
      resolvePeriod(state, now);
      if (state.status === 'paused' && state.periodEndsAt !== null) {
        // advancing while paused keeps the game paused on the next period
        state.pausedRemainingMs = state.periodEndsAt - now;
        state.periodEndsAt = null;
      }
      return { ok: true };
    case 'setPeriodSeconds': {
      const sec = Math.round(Number((args as { seconds?: number })?.seconds));
      if (!Number.isFinite(sec) || sec < 3 || sec > 120) return { ok: false, error: 'Seconds must be 3-120.' };
      state.settings.periodSeconds = sec;
      return { ok: true };
    }
    default:
      return { ok: false, error: `Unknown command ${cmd}` };
  }
}

export function results(state: CartelState): Record<PlayerId, PlayerResult> {
  const out: Record<PlayerId, PlayerResult> = {};
  for (const g of state.groups) for (const m of g.members) out[m] = { pnl: g.pnl[m], score: g.pnl[m] };
  return out;
}

// ---------------------------------------------------------------- views

function groupReveal(state: CartelState, g: CartelGroup) {
  return {
    label: g.label,
    members: g.members.map((m) => ({ id: m, name: state.names[m], pnl: g.pnl[m], fines: g.fines[m], rewards: g.rewards[m] })),
    periods: g.history.map((h) => ({
      period: h.period,
      widths: h.widths,
      wMin: h.wMin,
      demand: h.demand,
      news: h.news,
      normalOrders: h.normalOrders,
      toxicOrders: h.toxicOrders,
      fills: h.fills,
      audit: h.audit,
    })),
    convictions: g.convictions,
  };
}

function timing(state: CartelState) {
  return {
    status: state.status,
    period: Math.min(state.period, state.totalPeriods),
    resolved: Math.min(state.period - 1, state.totalPeriods),
    totalPeriods: state.settings.showPeriodCount || state.status === 'finished' ? state.totalPeriods : null,
    periodEndsAt: state.periodEndsAt,
    pausedRemainingMs: state.pausedRemainingMs,
    endedEarly: state.endedEarly,
  };
}

function publicRules(s: CartelSettings) {
  return {
    maxWidth: s.maxWidth,
    tickValue: s.tickValue,
    periodSeconds: s.periodSeconds,
    ordersPerMM: s.ordersPerMM,
    elasticity: s.elasticity,
    jumpTicks: s.jumpTicks,
    newsProb: s.newsProb,
    newsVisibility: s.newsVisibility,
    showRivalQuotes: s.showRivalQuotes,
    showGroupVolume: s.showGroupVolume,
    chat: s.chat,
    leniency: s.leniency,
    auditProb: s.auditProb,
    evidenceWindow: s.evidenceWindow,
    evidenceThreshold: s.evidenceThreshold,
    fineMultiple: s.fineMultiple,
    rewardShare: s.rewardShare,
    falseReportPenalty: s.falseReportPenalty,
  };
}

export function playerView(state: CartelState, pid: PlayerId) {
  const gi = state.playerGroup[pid];
  if (gi === undefined) return null;
  const g = state.groups[gi];
  const s = state.settings;
  const newsKnown = (h: PeriodRecord) => (s.newsVisibility === 'never' ? null : h.news);
  let cum = 0;
  const history = g.history.map((h) => {
    cum += h.pnl[pid];
    return {
      period: h.period,
      width: h.widths[pid],
      fills: h.fills[pid].normal + h.fills[pid].toxic,
      adverseFills: h.fills[pid].toxic,
      pnl: h.pnl[pid],
      cumTrading: cum,
      rivals: s.showRivalQuotes ? g.members.filter((m) => m !== pid).map((m) => ({ id: m, width: h.widths[m] })) : null,
      groupVolume: s.showGroupVolume ? h.normalOrders + h.toxicOrders : null,
      news: newsKnown(h),
      audit: h.audit ? (h.audit.convicted ? 'convicted' : 'clean') : null,
    };
  });
  return {
    type: 'cartel' as const,
    ...timing(state),
    rules: publicRules(s),
    me: pid,
    group: { label: g.label, members: g.members.map((m) => ({ id: m, name: state.names[m] })) },
    myQuote: g.quotes[pid],
    rivalQuotes: s.showRivalQuotes ? g.members.filter((m) => m !== pid).map((m) => ({ id: m, name: state.names[m], width: g.quotes[m] })) : null,
    newsNow: s.newsVisibility === 'before' && state.status !== 'finished' ? state.market.news[state.period - 1] ?? false : null,
    history,
    pnl: g.pnl[pid],
    tradingPnl: g.tradingPnl[pid],
    fines: g.fines[pid],
    rewards: g.rewards[pid],
    exposure: Math.round(g.tally[pid] * s.fineMultiple),
    canReport: s.leniency && state.status === 'running' && state.period >= (g.reportCooldownUntil[pid] ?? 0),
    chat: s.chat ? g.chat.slice(-60) : [],
    events: state.events.filter((e) => e.scope === 'all' || e.scope === gi).slice(-30),
    reveal: state.status === 'finished' ? groupReveal(state, g) : null,
  };
}

function roomSpread(state: CartelState) {
  const n = Math.min(state.period - 1, state.totalPeriods);
  const out: { period: number; avgBest: number }[] = [];
  for (let i = 0; i < n; i++) {
    const vals = state.groups.map((g) => g.history[i]?.wMin).filter((v): v is number => v !== undefined);
    if (vals.length) out.push({ period: i + 1, avgBest: vals.reduce((a, b) => a + b, 0) / vals.length });
  }
  return out;
}

export function screenView(state: CartelState) {
  const finished = state.status === 'finished';
  return {
    type: 'cartel' as const,
    ...timing(state),
    rules: publicRules(state.settings),
    groups: state.groups.map((g) => ({ label: g.label, members: g.members.map((m) => state.names[m]) })),
    events: state.events.filter((e) => e.scope === 'all').slice(-12),
    newsNow: state.settings.newsVisibility === 'before' && !finished ? state.market.news[state.period - 1] ?? false : null,
    roomSpread: roomSpread(state),
    reveal: finished
      ? {
          groups: state.groups.map((g) => groupReveal(state, g)),
          leaderboard: state.groups
            .flatMap((g) => g.members.map((m) => ({ id: m, name: state.names[m], group: g.label, pnl: g.pnl[m] })))
            .sort((a, b) => b.pnl - a.pnl),
        }
      : null,
  };
}

export function hostView(state: CartelState) {
  return {
    type: 'cartel' as const,
    ...timing(state),
    totalPeriods: state.totalPeriods,
    settings: state.settings,
    market: state.market,
    groups: state.groups.map((g) => ({
      ...groupReveal(state, g),
      quotes: g.quotes,
      tally: g.tally,
      evidence: evidence(state, g),
      chat: g.chat.slice(-100),
    })),
    events: state.events.slice(-60),
    roomSpread: roomSpread(state),
  };
}
