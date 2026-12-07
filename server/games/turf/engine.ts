// Turf: everyone opens a store on one shared city map at the same time, and every customer walks to
// the nearest store. Stores stay where they are between turns and moving costs a fee, so each turn
// is a reaction to where the whole room ended up last turn. Later rounds add city events (one
// neighbourhood booms or slumps for a turn, announced before anyone moves); the expert setting adds
// store sizes (bigger stores pull customers from farther away but cost money every turn).
// See docs/games/turf.md for the rules as players see them.

import type { Lineup, PlayerId, PlayerResult } from '../../../shared/types.js';
import { type PlacedStore, SIZE_LABEL, SIZE_REACH, STORE_SIZES, type StoreSize, type TurfMap, inBounds, territories } from '../../../shared/turf.js';
import { type RngState, makeRng } from '../../rng.js';
import { type CityBase, type CityEvent, cityMap, drawEvents, eventText, generateCity } from './map.js';

// ---------------------------------------------------------------- settings

export interface TurfSettings {
  turns: number;
  spots: number;
  /** Customers on the map per player in the round, so everyone's fair share is the same however many play. */
  customersPerPlayer: number;
  events: boolean;
  firstTurnSeconds: number;
  turnSeconds: number;
  revealSeconds: number;
  moveFee: number;
  sizes: boolean;
  storeCost: number;
  flagshipCost: number;
  lastTurnDouble: boolean;
  preview: boolean;
}

export const DEFAULT_SETTINGS: TurfSettings = {
  turns: 4,
  spots: 4,
  customersPerPlayer: 800,
  events: false,
  firstTurnSeconds: 100,
  turnSeconds: 75,
  revealSeconds: 15,
  moveFee: 100,
  sizes: false,
  storeCost: 450,
  flagshipCost: 1000,
  lastTurnDouble: false,
  preview: true,
};

export function normalizeSettings(raw: Record<string, unknown>): TurfSettings {
  const s: Record<string, unknown> = { ...DEFAULT_SETTINGS, ...raw };
  const num = (k: keyof TurfSettings, lo: number, hi: number) => {
    let v = Number(s[k]);
    if (!Number.isFinite(v)) v = DEFAULT_SETTINGS[k] as number;
    return Math.round(Math.min(hi, Math.max(lo, v)));
  };
  const bool = (k: keyof TurfSettings) => s[k] === true || s[k] === 'true';
  return {
    turns: num('turns', 1, 12),
    spots: num('spots', 2, 6),
    customersPerPlayer: num('customersPerPlayer', 100, 10_000),
    events: bool('events'),
    firstTurnSeconds: num('firstTurnSeconds', 10, 600),
    turnSeconds: num('turnSeconds', 10, 600),
    revealSeconds: num('revealSeconds', 3, 120),
    moveFee: num('moveFee', 0, 100_000),
    sizes: bool('sizes'),
    storeCost: num('storeCost', 0, 100_000),
    flagshipCost: num('flagshipCost', 0, 100_000),
    lastTurnDouble: bool('lastTurnDouble'),
    preview: bool('preview'),
  };
}

export function sizeCost(s: TurfSettings, size: StoreSize): number {
  if (!s.sizes) return 0;
  return size === 'flagship' ? s.flagshipCost : size === 'store' ? s.storeCost : 0;
}

// ---------------------------------------------------------------- state

export interface TurnRecord {
  turn: number;
  event: CityEvent | null;
  /** 2 when this turn counts double. */
  weight: number;
  stores: Record<PlayerId, PlacedStore | null>;
  customers: Record<PlayerId, number>;
  sizeCost: Record<PlayerId, number>;
  moveFee: Record<PlayerId, number>;
  /** customers × weight − costs (on a double turn the customers count double; fees and costs don't) */
  profit: Record<PlayerId, number>;
}

export type Phase = 'place' | 'reveal';

export interface TurfState {
  settings: TurfSettings;
  seed: number;
  rng: RngState;
  status: 'running' | 'paused' | 'finished';
  phase: Phase;
  turn: number;
  phaseEndsAt: number | null;
  pausedRemainingMs: number | null;
  city: CityBase;
  /** Events by turn (turn 2 onward), drawn at the start so a restored round replays the same city. */
  events: CityEvent[];
  /** This turn's map (the city with this turn's event applied). */
  map: TurfMap;
  players: PlayerId[];
  names: Record<PlayerId, string>;
  /** This turn's choice (secret until the turn ends). Carries over from last turn. */
  pos: Record<PlayerId, { x: number; y: number } | null>;
  size: Record<PlayerId, StoreSize>;
  /** "I'm done": when every player has locked in, the turn ends early. */
  locked: Record<PlayerId, boolean>;
  history: TurnRecord[];
  endedEarly: boolean;
}

export function createState(settings: TurfSettings, lineup: Lineup, names: Record<PlayerId, string>, seed: number, now: number): TurfState {
  const rng = makeRng(seed);
  const players = lineup.groups.flat();
  const city = generateCity(rng, settings.spots, settings.customersPerPlayer * Math.max(2, players.length));
  const events = settings.events ? drawEvents(rng, city, settings.turns) : [];
  return {
    settings,
    seed,
    rng,
    status: 'running',
    phase: 'place',
    turn: 1,
    phaseEndsAt: now + settings.firstTurnSeconds * 1000,
    pausedRemainingMs: null,
    city,
    events,
    map: cityMap(city),
    players,
    names: { ...names },
    pos: Object.fromEntries(players.map((p) => [p, null])),
    size: Object.fromEntries(players.map((p) => [p, 'kiosk' as StoreSize])),
    locked: Object.fromEntries(players.map((p) => [p, false])),
    history: [],
    endedEarly: false,
  };
}

const r2 = (n: number) => Math.round(n * 100) / 100;

function turnWeight(state: TurfState, turn: number): number {
  return state.settings.lastTurnDouble && turn === state.settings.turns ? 2 : 1;
}

export function eventFor(state: TurfState, turn: number): CityEvent | null {
  return state.events.find((e) => e.turn === turn) ?? null;
}

function mapFor(state: TurfState, turn: number): TurfMap {
  const e = eventFor(state, turn);
  if (!e) return cityMap(state.city);
  const factors = state.city.spots.map((_, k) => (k === e.spot ? e.factor : 1));
  return cityMap(state.city, factors);
}

function lastStores(state: TurfState): Record<PlayerId, PlacedStore | null> | null {
  return state.history.at(-1)?.stores ?? null;
}

// ---------------------------------------------------------------- turns

/** Score the turn that's ending: everyone's stores appear at once. */
function resolveTurn(state: TurfState): void {
  const s = state.settings;
  const prev = lastStores(state);
  const stores: (PlacedStore | null)[] = state.players.map((p) => {
    const at = state.pos[p];
    return at ? { x: at.x, y: at.y, size: s.sizes ? state.size[p] : 'kiosk' } : null;
  });
  const { customers } = territories(state.map, stores);
  const weight = turnWeight(state, state.turn);
  const rec: TurnRecord = { turn: state.turn, event: eventFor(state, state.turn), weight, stores: {}, customers: {}, sizeCost: {}, moveFee: {}, profit: {} };
  state.players.forEach((p, i) => {
    const st = stores[i];
    const before = prev?.[p] ?? null;
    const moved = !!(st && before && (before.x !== st.x || before.y !== st.y));
    rec.stores[p] = st;
    rec.customers[p] = r2(customers[i]);
    rec.sizeCost[p] = st ? sizeCost(s, st.size) : 0;
    rec.moveFee[p] = moved ? s.moveFee : 0;
    rec.profit[p] = r2(weight * customers[i] - rec.sizeCost[p] - rec.moveFee[p]);
  });
  state.history.push(rec);
}

export function endPhase(state: TurfState, now: number): void {
  const s = state.settings;
  if (state.status === 'finished') return;
  if (state.phase === 'place') {
    resolveTurn(state);
    state.phase = 'reveal';
    state.phaseEndsAt = now + s.revealSeconds * 1000;
    return;
  }
  if (state.turn >= s.turns) {
    state.status = 'finished';
    state.phaseEndsAt = null;
    state.pausedRemainingMs = null;
    return;
  }
  state.turn++;
  state.phase = 'place';
  state.map = mapFor(state, state.turn);
  // stores stay where they were (pos and size carry over); everyone has to lock in again
  for (const p of state.players) state.locked[p] = false;
  state.phaseEndsAt = now + s.turnSeconds * 1000;
}

export function tick(state: TurfState, now: number): boolean {
  if (state.status !== 'running' || state.phaseEndsAt === null || now < state.phaseEndsAt) return false;
  endPhase(state, now);
  return true;
}

// ---------------------------------------------------------------- player actions

export type TurfAction = { type: 'place'; x: number; y: number } | { type: 'size'; size: StoreSize } | { type: 'lock'; locked?: boolean };

export function applyAction(state: TurfState, pid: PlayerId, action: TurfAction, now: number): { ok: boolean; error?: string } {
  if (!state.players.includes(pid)) return { ok: false, error: 'You are not in this round.' };
  if (state.status === 'finished') return { ok: false, error: 'The round is over.' };
  if (state.status === 'paused') return { ok: false, error: 'Paused.' };
  if (state.phase !== 'place') return { ok: false, error: 'Everyone’s stores are being revealed. You can move again next turn.' };
  switch (action?.type) {
    case 'place': {
      const x = Number(action.x);
      const y = Number(action.y);
      if (!inBounds(state.map, x, y)) return { ok: false, error: 'That spot is off the map.' };
      state.pos[pid] = { x, y };
      state.locked[pid] = false;
      return { ok: true };
    }
    case 'size': {
      if (!state.settings.sizes) return { ok: false, error: 'Store sizes are not part of this round.' };
      if (!STORE_SIZES.includes(action.size)) return { ok: false, error: 'Pick Kiosk, Store or Flagship.' };
      state.size[pid] = action.size;
      state.locked[pid] = false;
      return { ok: true };
    }
    case 'lock': {
      const lock = action.locked !== false;
      if (lock && !state.pos[pid]) return { ok: false, error: 'Place your store on the map first.' };
      state.locked[pid] = lock;
      // everyone's done: end the turn now (the next tick resolves it)
      if (state.players.every((p) => state.locked[p])) state.phaseEndsAt = Math.min(state.phaseEndsAt ?? now, now);
      return { ok: true };
    }
    default:
      return { ok: false, error: 'Unknown action.' };
  }
}

// ---------------------------------------------------------------- control

export function pause(state: TurfState, now: number): void {
  if (state.status !== 'running') return;
  state.pausedRemainingMs = Math.max(0, (state.phaseEndsAt ?? now) - now);
  state.phaseEndsAt = null;
  state.status = 'paused';
}

export function resume(state: TurfState, now: number): void {
  if (state.status !== 'paused') return;
  state.phaseEndsAt = now + Math.max(state.pausedRemainingMs ?? 0, 3000);
  state.pausedRemainingMs = null;
  state.status = 'running';
}

/** Stop now. A turn still being placed doesn't count; finished turns do. */
export function finishNow(state: TurfState): void {
  if (state.status === 'finished') return;
  state.status = 'finished';
  state.phaseEndsAt = null;
  state.pausedRemainingMs = null;
  state.endedEarly = true;
}

const PHASE_KEYS: Record<string, keyof TurfSettings> = { first: 'firstTurnSeconds', turn: 'turnSeconds', reveal: 'revealSeconds' };

export function hostCommand(state: TurfState, cmd: string, args: unknown, now: number): { ok: boolean; error?: string } {
  switch (cmd) {
    case 'advance': {
      if (state.status === 'finished') return { ok: false, error: 'Round is over.' };
      const paused = state.status === 'paused';
      endPhase(state, now);
      if (paused && (state.status as string) !== 'finished' && state.phaseEndsAt !== null) {
        state.pausedRemainingMs = state.phaseEndsAt - now;
        state.phaseEndsAt = null;
      }
      return { ok: true };
    }
    case 'setSeconds': {
      const a = (args ?? {}) as { phase?: string; seconds?: number };
      const key = PHASE_KEYS[String(a.phase)];
      const sec = Math.round(Number(a.seconds));
      if (!key) return { ok: false, error: 'Phase must be first, turn or reveal.' };
      if (!Number.isFinite(sec) || sec < 3 || sec > 600) return { ok: false, error: 'Seconds must be 3-600.' };
      (state.settings[key] as number) = sec;
      return { ok: true };
    }
    default:
      return { ok: false, error: `Unknown command ${cmd}` };
  }
}

// ---------------------------------------------------------------- scoring

export function totals(state: TurfState): Record<PlayerId, number> {
  const out: Record<PlayerId, number> = Object.fromEntries(state.players.map((p) => [p, 0]));
  for (const t of state.history) for (const p of state.players) out[p] += t.profit[p] ?? 0;
  for (const p of state.players) out[p] = r2(out[p]);
  return out;
}

export function results(state: TurfState): Record<PlayerId, PlayerResult> {
  const tot = totals(state);
  return Object.fromEntries(state.players.map((p) => [p, { pnl: tot[p], score: tot[p] }]));
}

/** 1-based ranks by value, highest first; ties share the best rank. */
function ranks(values: Record<PlayerId, number>): Record<PlayerId, number> {
  const ids = Object.keys(values);
  return Object.fromEntries(ids.map((id) => [id, 1 + ids.filter((o) => values[o] > values[id] + 1e-9).length]));
}

// ---------------------------------------------------------------- views

function phaseLabel(state: TurfState): string {
  if (state.status === 'finished') return 'Round over';
  if (state.phase === 'reveal') return `Turn ${state.turn} results`;
  return state.turn === 1 || !lastStores(state) ? 'Place your store' : 'Stay or move';
}

function publicRules(s: TurfSettings) {
  return {
    turns: s.turns,
    spots: s.spots,
    customersPerPlayer: s.customersPerPlayer,
    events: s.events,
    moveFee: s.moveFee,
    sizes: s.sizes,
    storeCost: s.storeCost,
    flagshipCost: s.flagshipCost,
    reach: SIZE_REACH,
    sizeLabels: SIZE_LABEL,
    lastTurnDouble: s.lastTurnDouble,
    preview: s.preview,
    firstTurnSeconds: s.firstTurnSeconds,
    turnSeconds: s.turnSeconds,
    revealSeconds: s.revealSeconds,
  };
}

function lastTurnView(state: TurfState) {
  const t = state.history.at(-1);
  if (!t) return null;
  const rk = ranks(t.profit);
  return {
    turn: t.turn,
    weight: t.weight,
    event: t.event ? eventText(state.city, t.event) : null,
    rows: state.players
      .map((p) => ({ id: p, name: state.names[p], customers: t.customers[p], profit: t.profit[p], sizeCost: t.sizeCost[p], moveFee: t.moveFee[p], rank: rk[p], store: t.stores[p] }))
      .sort((a, b) => b.profit - a.profit || a.name.localeCompare(b.name)),
  };
}

function baseView(state: TurfState) {
  const last = lastStores(state);
  return {
    type: 'turf' as const,
    status: state.status,
    phase: state.phase,
    phaseLabel: phaseLabel(state),
    turn: state.turn,
    turns: state.settings.turns,
    turnWeight: turnWeight(state, state.turn),
    phaseEndsAt: state.phaseEndsAt,
    pausedRemainingMs: state.pausedRemainingMs,
    endedEarly: state.endedEarly,
    rules: publicRules(state.settings),
    map: state.map,
    /** This turn's event, announced before anyone moves. */
    event: eventFor(state, state.turn) ? { ...eventFor(state, state.turn)!, text: eventText(state.city, eventFor(state, state.turn)!) } : null,
    /** Everyone in the round, in a fixed order (their colour on the map is their position here). */
    players: state.players.map((p, i) => ({ id: p, name: state.names[p], color: i })),
    /** Where every store stood at the end of the last turn (public), in `players` order. */
    last: last ? state.players.map((p) => last[p] ?? null) : null,
    lastTurn: lastTurnView(state),
    placedCount: state.players.filter((p) => state.pos[p]).length,
    lockedCount: state.players.filter((p) => state.locked[p]).length,
  };
}

function leaderboard(state: TurfState) {
  const tot = totals(state);
  const rk = ranks(tot);
  return state.players.map((p) => ({ id: p, name: state.names[p], total: tot[p], rank: rk[p] })).sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
}

export function playerView(state: TurfState, pid: PlayerId) {
  if (!state.players.includes(pid)) return null;
  const tot = totals(state);
  const myHistory = state.history.map((t) => {
    const rk = ranks(t.profit);
    return { turn: t.turn, weight: t.weight, customers: t.customers[pid], sizeCost: t.sizeCost[pid], moveFee: t.moveFee[pid], profit: t.profit[pid], rank: rk[pid], of: state.players.length, store: t.stores[pid] };
  });
  const finished = state.status === 'finished';
  const board = finished ? leaderboard(state) : null;
  const myRank = board?.find((r) => r.id === pid)?.rank ?? 0;
  return {
    ...baseView(state),
    me: pid,
    myIndex: state.players.indexOf(pid),
    myPos: state.pos[pid],
    mySize: state.size[pid],
    myLocked: state.locked[pid],
    myTotal: tot[pid],
    myHistory,
    canPlace: state.status === 'running' && state.phase === 'place',
    // only your own result and rank: the full ranking is the host's
    final: board ? { rank: myRank, of: board.length, total: tot[pid] } : null,
  };
}

/** The projector: no leaderboard (the ranking is the host's). */
export function screenView(state: TurfState) {
  return baseView(state);
}

export function hostView(state: TurfState) {
  const tot = totals(state);
  return {
    ...baseView(state),
    settings: state.settings,
    /** This turn's choices so far (secret from players until the turn ends). */
    current: state.players.map((p) => ({ id: p, name: state.names[p], pos: state.pos[p], size: state.size[p], locked: state.locked[p], total: tot[p] })),
    history: state.history,
    leaderboard: leaderboard(state),
  };
}
