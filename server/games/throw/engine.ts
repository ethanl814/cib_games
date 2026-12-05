// Throw: a card game you can trade, where the owner of each seat controls its draws.
//
// Tables of 4-6 seats play a blackjack-style hand (closest to 21 wins). Everyone trades contracts
// "Seat k wins" (pays 100) on a live order book. You own one seat: you see its hidden cards and you
// decide when it hits, so if you're short your own seat you can deliberately bust it ("throw").
// Each table has its own deck by default; an optional duplicate mode deals every table the same cards.
// See docs/games/throw.md for the rules as players see them.

import type { Lineup, PlayerId, PlayerResult } from '../../../shared/types.js';
import { type RngState, makeRng, rand, shuffle } from '../../rng.js';

// ---------------------------------------------------------------- settings

export type Form4Mode = 'off' | 'phase';
/**
 * separate: every table gets its own shuffle (default). duplicate: every table gets the same cards;
 * fairer scoring, but players at different tables can compare hidden cards, so use it only when
 * tables can't talk to each other.
 */
export type DealMode = 'separate' | 'duplicate';

export interface ThrowSettings {
  seats: number;
  hands: number;
  hiddenCards: number;
  dealMode: DealMode;
  tradeSeconds: number;
  decideSeconds: number;
  drawTradeSeconds: number;
  revealSeconds: number;
  maxDraws: number;
  maxPosition: number;
  maxOrderQty: number;
  ownShortLimit: number;
  ownerBonus: number;
  form4: Form4Mode;
  houseMM: boolean;
  houseSpread: number;
  houseSize: number;
  mcSims: number;
  duplicateScoring: boolean;
  announceBusts: boolean;
}

export const DEFAULT_SETTINGS: ThrowSettings = {
  seats: 5,
  hands: 3,
  hiddenCards: 1,
  dealMode: 'separate',
  tradeSeconds: 60,
  decideSeconds: 12,
  drawTradeSeconds: 20,
  revealSeconds: 12,
  maxDraws: 3,
  maxPosition: 10,
  maxOrderQty: 5,
  ownShortLimit: 0,
  ownerBonus: 0,
  form4: 'off',
  houseMM: true,
  houseSpread: 12,
  houseSize: 3,
  mcSims: 2500,
  duplicateScoring: true,
  announceBusts: false,
};

export const HOUSE = '#house';
const MAX_TAPE = 80;

export function normalizeSettings(raw: Record<string, unknown>): ThrowSettings {
  const s: Record<string, unknown> = { ...DEFAULT_SETTINGS, ...raw };
  const num = (k: keyof ThrowSettings, lo: number, hi: number) => {
    let v = Number(s[k]);
    if (!Number.isFinite(v)) v = DEFAULT_SETTINGS[k] as number;
    return Math.round(Math.min(hi, Math.max(lo, v)));
  };
  const bool = (k: keyof ThrowSettings) => s[k] === true || s[k] === 'true';
  const out: ThrowSettings = {
    seats: num('seats', 4, 6),
    hands: num('hands', 1, 20),
    hiddenCards: num('hiddenCards', 1, 2),
    dealMode: s.dealMode === 'duplicate' ? 'duplicate' : 'separate',
    tradeSeconds: num('tradeSeconds', 5, 300),
    decideSeconds: num('decideSeconds', 3, 120),
    drawTradeSeconds: num('drawTradeSeconds', 3, 300),
    revealSeconds: num('revealSeconds', 3, 120),
    maxDraws: num('maxDraws', 1, 4),
    maxPosition: num('maxPosition', 1, 100),
    maxOrderQty: num('maxOrderQty', 1, 100),
    ownShortLimit: num('ownShortLimit', 0, 100),
    ownerBonus: num('ownerBonus', 0, 100_000),
    form4: s.form4 === 'phase' ? 'phase' : 'off',
    houseMM: bool('houseMM'),
    houseSpread: num('houseSpread', 2, 60),
    houseSize: num('houseSize', 1, 50),
    mcSims: num('mcSims', 200, 20_000),
    duplicateScoring: bool('duplicateScoring'),
    announceBusts: bool('announceBusts'),
  };
  out.ownShortLimit = Math.min(out.ownShortLimit, out.maxPosition);
  out.maxOrderQty = Math.min(out.maxOrderQty, out.maxPosition);
  // every seat needs its starting cards plus its draw pile from one 52-card deck
  out.maxDraws = Math.min(out.maxDraws, Math.floor(52 / out.seats) - 1 - out.hiddenCards);
  return out;
}

// ---------------------------------------------------------------- cards

// A card is 0..51: rank = c % 13 (0 = A, 1..8 = 2..9, 9 = 10, 10 = J, 11 = Q, 12 = K), suit = c / 13.
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const SUITS = ['S', 'H', 'D', 'C'];

export function cardValue(c: number): number {
  const r = c % 13;
  return r === 0 ? 1 : r >= 9 ? 10 : r + 1;
}

/** "AS", "10H", "KD": what views carry. Each code is unique within a deck. */
export function cardCode(c: number): string {
  return RANKS[c % 13] + SUITS[Math.floor(c / 13)];
}

export function parseCard(code: string): number {
  const suit = SUITS.indexOf(code.slice(-1));
  const rank = RANKS.indexOf(code.slice(0, -1));
  if (suit < 0 || rank < 0) throw new Error(`bad card ${code}`);
  return suit * 13 + rank;
}

/** Best blackjack total (aces count 11 when that doesn't bust). */
export function handTotal(cards: number[]): { total: number; soft: boolean } {
  let sum = 0;
  let aces = 0;
  for (const c of cards) {
    sum += cardValue(c);
    if (c % 13 === 0) aces++;
  }
  if (aces > 0 && sum + 10 <= 21) return { total: sum + 10, soft: true };
  return { total: sum, soft: false };
}

/** The house rule: hit while the total is under 17; stand on any 17 (soft or hard). */
export function houseWantsHit(cards: number[]): boolean {
  return handTotal(cards).total < 17;
}

/**
 * Winners: highest total <= 21. If everyone busts, the lowest total wins. Ties share.
 * Returns the payout per contract for each seat (sums to 100).
 */
export function payouts(totals: number[]): { winners: number[]; pay: number[] } {
  const alive = totals.map((t, i) => [t, i] as const).filter(([t]) => t <= 21);
  let winners: number[];
  if (alive.length > 0) {
    const best = Math.max(...alive.map(([t]) => t));
    winners = alive.filter(([t]) => t === best).map(([, i]) => i);
  } else {
    const low = Math.min(...totals);
    winners = totals.map((t, i) => [t, i] as const).filter(([t]) => t === low).map(([, i]) => i);
  }
  const pay = totals.map((_, i) => (winners.includes(i) ? 100 / winners.length : 0));
  return { winners, pay };
}

// ---------------------------------------------------------------- Monte Carlo fair value

export interface McSeat {
  /** Cards whose identity is known (up card, drawn cards, and the hidden cards if known). */
  known: number[];
  /** How many of this seat's cards are still unknown (its hidden cards, if we can't see them). */
  unknown: number;
  /** Can this seat still draw? (Simulated with the house rule.) */
  active: boolean;
}

/**
 * Win probability (x100) per seat by simulation. Unknown cards are drawn without replacement from
 * the deck minus every known card; active seats keep drawing by the house rule for up to
 * `remainingDraws` more cards. Ignores what past decisions might reveal (deliberately simple).
 */
export function winProbs(seats: McSeat[], remainingDraws: number, sims: number, rnd: () => number): number[] {
  const knownSet = new Set<number>();
  for (const s of seats) for (const c of s.known) knownSet.add(c);
  const pool: number[] = [];
  for (let c = 0; c < 52; c++) if (!knownSet.has(c)) pool.push(c);
  const n = seats.length;
  const acc = new Array<number>(n).fill(0);
  const work = pool.slice();
  const totals = new Array<number>(n);
  const cards: number[] = [];
  for (let sim = 0; sim < sims; sim++) {
    let next = 0;
    const draw = () => {
      const j = next + Math.floor(rnd() * (work.length - next));
      const c = work[j];
      work[j] = work[next];
      work[next] = c;
      next++;
      return c;
    };
    for (let i = 0; i < n; i++) {
      const s = seats[i];
      cards.length = 0;
      for (const c of s.known) cards.push(c);
      for (let k = 0; k < s.unknown; k++) cards.push(draw());
      if (s.active) {
        for (let k = 0; k < remainingDraws && houseWantsHit(cards) && next < work.length; k++) cards.push(draw());
      }
      totals[i] = handTotal(cards).total;
    }
    const { pay } = payouts(totals);
    for (let i = 0; i < n; i++) acc[i] += pay[i];
  }
  return acc.map((a) => a / sims);
}

// ---------------------------------------------------------------- state

export interface SeatState {
  owner: PlayerId | null;
  drawn: number[];
  done: boolean;
  busted: boolean;
  decision: 'hit' | 'stand' | null;
  /** Hits taken: by an explicit owner choice or by the house rule, with the owner's own-seat position at the time. */
  hits: { round: number; chosen: boolean; ownPos: number }[];
}

export interface Order {
  id: number;
  pid: string;
  side: 'buy' | 'sell';
  price: number;
  qty: number;
  ts: number;
}

export interface Book {
  bids: Order[]; // best (highest) first, then oldest
  asks: Order[]; // best (lowest) first, then oldest
}

export interface Trade {
  id: number;
  seat: number;
  price: number;
  qty: number;
  buyer: string;
  seller: string;
  at: number;
  hand: number;
}

export interface Form4Snapshot {
  label: string;
  at: number;
  /** Each owner's net position in their own seat (null for house seats). */
  positions: (number | null)[];
}

export interface HandResult {
  hand: number;
  winners: number[];
  totals: number[];
  busted: boolean[];
  hidden: number[][];
  up: number[];
  drawn: number[][];
  pay: number[];
  owners: (PlayerId | null)[];
  ownerPos: (number | null)[];
  suspectedThrow: boolean[];
  pnl: Record<PlayerId, number>;
  bonus: Record<PlayerId, number>;
  housePnl: number;
}

export interface TableState {
  index: number;
  label: string;
  humans: PlayerId[];
  /** This table's cards for the current hand (identical across tables only in duplicate mode). */
  deal: Deal;
  seats: SeatState[];
  books: Book[];
  pos: Record<string, number[]>;
  cash: Record<string, number>;
  handStartCash: Record<string, number>;
  tape: Trade[];
  fair: number[];
  lastPrice: (number | null)[];
  form4: Form4Snapshot[];
  lastResult: HandResult | null;
}

export interface Deal {
  hidden: number[][];
  up: number[];
  piles: number[][];
}

export interface HandLog {
  hand: number;
  pnl: Record<PlayerId, number>;
  seatOf: Record<PlayerId, number>;
}

export type Phase = 'trade' | 'decide' | 'settle';

export interface ThrowState {
  settings: ThrowSettings;
  seed: number;
  rng: RngState;
  mcRng: RngState;
  status: 'running' | 'paused' | 'finished';
  hand: number;
  phase: Phase;
  /** Draw rounds completed in this hand. During 'decide', round drawRound + 1 is being decided. */
  drawRound: number;
  phaseEndsAt: number | null;
  pausedRemainingMs: number | null;
  tables: TableState[];
  playerTable: Record<PlayerId, number>;
  playerSeat: Record<PlayerId, number>;
  names: Record<PlayerId, string>;
  nextId: number;
  handLog: HandLog[];
  endedEarly: boolean;
  /** Milliseconds the last fair-value computation took (all tables). */
  mcMs: number;
}

// ---------------------------------------------------------------- setup

/** Split any table the host overfilled by hand into extra tables, so every player gets a seat. */
function fitTables(lineup: Lineup, seats: number): Lineup {
  const groups: string[][] = [];
  const labels: string[] = [];
  lineup.groups.forEach((g, i) => {
    const label = lineup.labels[i] ?? String.fromCharCode(65 + i);
    for (let k = 0; k < g.length; k += seats) {
      groups.push(g.slice(k, k + seats));
      labels.push(k === 0 ? label : `${label}${k / seats + 1}`);
    }
  });
  return { groups, labels };
}

export function createState(settings: ThrowSettings, rawLineup: Lineup, names: Record<PlayerId, string>, seed: number, now: number): ThrowState {
  const rng = makeRng(seed);
  const lineup = fitTables(rawLineup, settings.seats);
  const playerTable: Record<PlayerId, number> = {};
  const playerSeat: Record<PlayerId, number> = {};
  const tables: TableState[] = lineup.groups.map((humans, index) => {
    // humans take random seat indices; the rest are house seats
    const seatIdx = shuffle(rng, Array.from({ length: settings.seats }, (_, i) => i)).slice(0, Math.min(humans.length, settings.seats));
    const owners: (PlayerId | null)[] = Array.from({ length: settings.seats }, () => null);
    humans.forEach((pid, k) => {
      if (k < seatIdx.length) {
        owners[seatIdx[k]] = pid;
        playerTable[pid] = index;
        playerSeat[pid] = seatIdx[k];
      }
    });
    const ids = [...humans.filter((h) => playerTable[h] === index), HOUSE];
    return {
      index,
      label: lineup.labels[index] ?? String.fromCharCode(65 + index),
      humans: humans.filter((h) => playerTable[h] === index),
      deal: { hidden: [], up: [], piles: [] },
      seats: owners.map((owner) => ({ owner, drawn: [], done: false, busted: false, decision: null, hits: [] })),
      books: owners.map(() => ({ bids: [], asks: [] })),
      pos: Object.fromEntries(ids.map((id) => [id, owners.map(() => 0)])),
      cash: Object.fromEntries(ids.map((id) => [id, 0])),
      handStartCash: Object.fromEntries(ids.map((id) => [id, 0])),
      tape: [],
      fair: owners.map(() => 100 / settings.seats),
      lastPrice: owners.map(() => null),
      form4: [],
      lastResult: null,
    };
  });
  const state: ThrowState = {
    settings,
    seed,
    rng,
    mcRng: makeRng((seed ^ 0x5bd1e995) >>> 0),
    status: 'running',
    hand: 0,
    phase: 'trade',
    drawRound: 0,
    phaseEndsAt: null,
    pausedRemainingMs: null,
    tables,
    playerTable,
    playerSeat,
    names: { ...names },
    nextId: 1,
    handLog: [],
    endedEarly: false,
    mcMs: 0,
  };
  startHand(state, now);
  return state;
}

function startHand(state: ThrowState, now: number): void {
  const s = state.settings;
  state.hand++;
  state.phase = 'trade';
  state.drawRound = 0;
  const h = s.hiddenCards;
  const per = h + 1 + s.maxDraws;
  const newDeal = (): Deal => {
    const deck = shuffle(state.rng, Array.from({ length: 52 }, (_, i) => i));
    return {
      hidden: Array.from({ length: s.seats }, (_, i) => deck.slice(i * per, i * per + h)),
      up: Array.from({ length: s.seats }, (_, i) => deck[i * per + h]),
      piles: Array.from({ length: s.seats }, (_, i) => deck.slice(i * per + h + 1, i * per + h + 1 + s.maxDraws)),
    };
  };
  // duplicate: one deck copied to every table; separate: a fresh shuffle per table (in table order,
  // so a seed always produces the same deals)
  const shared = s.dealMode === 'duplicate' ? newDeal() : null;
  for (const t of state.tables) {
    t.deal = shared ? { hidden: shared.hidden.map((x) => x.slice()), up: shared.up.slice(), piles: shared.piles.map((x) => x.slice()) } : newDeal();
    for (const seat of t.seats) {
      seat.drawn = [];
      seat.done = false;
      seat.busted = false;
      seat.decision = null;
      seat.hits = [];
    }
    t.books = t.seats.map(() => ({ bids: [], asks: [] }));
    for (const id of Object.keys(t.pos)) t.pos[id] = t.seats.map(() => 0);
    t.handStartCash = { ...t.cash };
    t.lastPrice = t.seats.map(() => null);
    t.form4 = [];
    t.lastResult = null;
  }
  state.phaseEndsAt = now + s.tradeSeconds * 1000;
  refreshFairAndQuotes(state, now);
}

// ---------------------------------------------------------------- helpers

export function seatCards(state: ThrowState, s: number, t: TableState): number[] {
  void state;
  return [...t.deal.hidden[s], t.deal.up[s], ...t.seats[s].drawn];
}

function isActive(state: ThrowState, seat: SeatState): boolean {
  return !seat.done && seat.drawn.length < state.settings.maxDraws;
}

function anyActive(state: ThrowState): boolean {
  return state.tables.some((t) => t.seats.some((seat) => isActive(state, seat)));
}

function tradingOpen(state: ThrowState): boolean {
  return state.status === 'running' && (state.phase === 'trade' || state.phase === 'decide');
}

// ---------------------------------------------------------------- order book

function sortBook(book: Book): void {
  book.bids.sort((a, b) => b.price - a.price || a.ts - b.ts || a.id - b.id);
  book.asks.sort((a, b) => a.price - b.price || a.ts - b.ts || a.id - b.id);
}

function resting(t: TableState, pid: string, seat: number, side: 'buy' | 'sell'): number {
  const list = side === 'buy' ? t.books[seat].bids : t.books[seat].asks;
  let q = 0;
  for (const o of list) if (o.pid === pid) q += o.qty;
  return q;
}

/** How many more contracts `pid` may buy / sell on `seat`, counting resting orders. */
export function capacity(state: ThrowState, t: TableState, pid: string, seat: number): { buy: number; sell: number } {
  const s = state.settings;
  const pos = t.pos[pid]?.[seat] ?? 0;
  const own = t.seats[seat].owner === pid;
  const shortLimit = own ? s.ownShortLimit : s.maxPosition;
  return {
    buy: Math.max(0, s.maxPosition - pos - resting(t, pid, seat, 'buy')),
    sell: Math.max(0, shortLimit + pos - resting(t, pid, seat, 'sell')),
  };
}

function execute(state: ThrowState, t: TableState, seat: number, buyer: string, seller: string, price: number, qty: number, now: number): void {
  t.pos[buyer][seat] += qty;
  t.pos[seller][seat] -= qty;
  t.cash[buyer] -= price * qty;
  t.cash[seller] += price * qty;
  t.lastPrice[seat] = price;
  t.tape.push({ id: state.nextId++, seat, price, qty, buyer, seller, at: now, hand: state.hand });
  if (t.tape.length > MAX_TAPE) t.tape.splice(0, t.tape.length - MAX_TAPE);
}

export interface OrderResult {
  ok: boolean;
  error?: string;
  filled?: number;
  orderId?: number;
}

/** Match an incoming order (price-time priority, trades at the resting price), then rest any remainder. */
export function submitOrder(
  state: ThrowState,
  t: TableState,
  pid: string,
  seat: number,
  side: 'buy' | 'sell',
  price: number,
  qty: number,
  ioc: boolean,
  now: number,
): OrderResult {
  const s = state.settings;
  if (!(seat >= 0 && seat < t.seats.length)) return { ok: false, error: 'No such seat.' };
  if (!Number.isInteger(price) || price < 1 || price > 99) return { ok: false, error: 'Price must be a whole number from 1 to 99.' };
  if (!Number.isInteger(qty) || qty < 1) return { ok: false, error: 'Quantity must be at least 1.' };
  const book = t.books[seat];
  if (pid !== HOUSE) {
    if (qty > s.maxOrderQty) return { ok: false, error: `At most ${s.maxOrderQty} per order.` };
    // Limits count resting orders on the SAME side only, so the opposite-side orders that
    // self-trade prevention would pull (below) can't change this check.
    const cap = capacity(state, t, pid, seat);
    if (side === 'buy' && qty > cap.buy) {
      return { ok: false, error: cap.buy === 0 ? `Position limit: you can't buy more of Seat ${seat + 1}.` : `Position limit: you can buy at most ${cap.buy} more of Seat ${seat + 1} (resting orders count).` };
    }
    if (side === 'sell' && qty > cap.sell) {
      const own = t.seats[seat].owner === pid;
      const why = own ? (s.ownShortLimit === 0 ? "You can't be short your own seat this round." : `You can be short at most ${s.ownShortLimit} of your own seat.`) : 'Position limit reached.';
      return { ok: false, error: cap.sell === 0 ? why : `${why} You can sell at most ${cap.sell} more (resting orders count).` };
    }
    // accepted: self-trade prevention pulls your own resting orders that this order would hit
    if (side === 'buy') book.asks = book.asks.filter((o) => !(o.pid === pid && o.price <= price));
    else book.bids = book.bids.filter((o) => !(o.pid === pid && o.price >= price));
  }
  let left = qty;
  let filled = 0;
  const opp = side === 'buy' ? book.asks : book.bids;
  while (left > 0 && opp.length > 0) {
    const best = opp[0];
    if (side === 'buy' ? best.price > price : best.price < price) break;
    if (best.pid === pid) {
      // only the house can reach here with its own order; never trade with yourself
      opp.shift();
      continue;
    }
    const q = Math.min(left, best.qty);
    if (side === 'buy') execute(state, t, seat, pid, best.pid, best.price, q, now);
    else execute(state, t, seat, best.pid, pid, best.price, q, now);
    best.qty -= q;
    left -= q;
    filled += q;
    if (best.qty === 0) opp.shift();
  }
  let orderId: number | undefined;
  if (left > 0 && !ioc) {
    orderId = state.nextId++;
    (side === 'buy' ? book.bids : book.asks).push({ id: orderId, pid, side, price, qty: left, ts: now });
    sortBook(book);
  }
  return { ok: true, filled, orderId };
}

function cancelWhere(t: TableState, pred: (o: Order, seat: number) => boolean): number {
  let n = 0;
  t.books.forEach((b, seat) => {
    const keepB = b.bids.filter((o) => !pred(o, seat));
    const keepA = b.asks.filter((o) => !pred(o, seat));
    n += b.bids.length - keepB.length + b.asks.length - keepA.length;
    b.bids = keepB;
    b.asks = keepA;
  });
  return n;
}

// ---------------------------------------------------------------- house market maker

function publicMcSeats(state: ThrowState, t: TableState): McSeat[] {
  return t.seats.map((seat, i) => ({
    known: [t.deal.up[i], ...seat.drawn],
    unknown: state.settings.hiddenCards,
    active: isActive(state, seat),
  }));
}

function refreshFairAndQuotes(state: ThrowState, now: number): void {
  const s = state.settings;
  const start = performance.now();
  const remaining = s.maxDraws - state.drawRound;
  for (const t of state.tables) {
    t.fair = winProbs(publicMcSeats(state, t), remaining, s.mcSims, () => rand(state.mcRng));
    cancelWhere(t, (o) => o.pid === HOUSE);
    if (!s.houseMM) continue;
    t.seats.forEach((_, seat) => {
      const bid = Math.round(t.fair[seat] - s.houseSpread / 2);
      const ask = Math.round(t.fair[seat] + s.houseSpread / 2);
      if (bid >= 1) submitOrder(state, t, HOUSE, seat, 'buy', Math.min(99, bid), s.houseSize, false, now);
      if (ask <= 99) submitOrder(state, t, HOUSE, seat, 'sell', Math.max(1, ask), s.houseSize, false, now);
    });
  }
  state.mcMs = Math.round((performance.now() - start) * 10) / 10;
}

// ---------------------------------------------------------------- phases

function snapshotForm4(state: ThrowState, now: number): void {
  if (state.settings.form4 !== 'phase') return;
  const label = state.drawRound === 0 ? `Hand ${state.hand}: after opening trade` : `Hand ${state.hand}: after draw ${state.drawRound}`;
  for (const t of state.tables) {
    t.form4.push({ label, at: now, positions: t.seats.map((seat, i) => (seat.owner ? t.pos[seat.owner][i] : null)) });
  }
}

function resolveDraws(state: ThrowState): void {
  const round = state.drawRound + 1;
  for (const t of state.tables) {
    t.seats.forEach((seat, i) => {
      if (!isActive(state, seat)) return;
      const cards = seatCards(state, i, t);
      const chosen = seat.owner !== null && seat.decision !== null;
      const hit = chosen ? seat.decision === 'hit' : houseWantsHit(cards);
      if (hit) {
        seat.hits.push({ round, chosen, ownPos: seat.owner ? t.pos[seat.owner][i] : 0 });
        seat.drawn.push(t.deal.piles[i][seat.drawn.length]);
        if (handTotal(seatCards(state, i, t)).total > 21) {
          seat.busted = true;
          seat.done = true;
        }
      } else {
        seat.done = true;
      }
      seat.decision = null;
    });
  }
}

function settleHand(state: ThrowState): void {
  const s = state.settings;
  for (const t of state.tables) {
    const totals = t.seats.map((_, i) => handTotal(seatCards(state, i, t)).total);
    const busted = totals.map((x) => x > 21);
    const { winners, pay } = payouts(totals);
    cancelWhere(t, () => true);
    const ownerPos = t.seats.map((seat, i) => (seat.owner ? t.pos[seat.owner][i] : null));
    for (const id of Object.keys(t.pos)) {
      let gain = 0;
      t.pos[id].forEach((p, i) => (gain += p * pay[i]));
      t.cash[id] += gain;
      t.pos[id] = t.seats.map(() => 0);
    }
    const bonus: Record<PlayerId, number> = {};
    if (s.ownerBonus > 0) {
      for (const w of winners) {
        const owner = t.seats[w].owner;
        if (owner) {
          const b = s.ownerBonus / winners.length;
          bonus[owner] = (bonus[owner] ?? 0) + b;
          t.cash[owner] += b;
        }
      }
    }
    const pnl: Record<PlayerId, number> = {};
    for (const h of t.humans) pnl[h] = t.cash[h] - t.handStartCash[h];
    t.lastResult = {
      hand: state.hand,
      winners,
      totals,
      busted,
      hidden: t.deal.hidden.map((h) => h.slice()),
      up: t.deal.up.slice(),
      drawn: t.seats.map((seat) => seat.drawn.slice()),
      pay,
      owners: t.seats.map((seat) => seat.owner),
      ownerPos,
      suspectedThrow: t.seats.map((seat, i) => busted[i] && seat.owner !== null && seat.hits.some((h) => h.chosen && h.ownPos < 0)),
      pnl,
      bonus,
      housePnl: t.cash[HOUSE] - t.handStartCash[HOUSE],
    };
  }
  const pnl: Record<PlayerId, number> = {};
  const seatOf: Record<PlayerId, number> = {};
  for (const t of state.tables) {
    for (const h of t.humans) {
      pnl[h] = t.lastResult!.pnl[h];
      seatOf[h] = state.playerSeat[h];
    }
  }
  state.handLog.push({ hand: state.hand, pnl, seatOf });
}

/** End the current phase and move to the next one. */
export function endPhase(state: ThrowState, now: number): void {
  const s = state.settings;
  if (state.status === 'finished') return;
  switch (state.phase) {
    case 'trade':
      snapshotForm4(state, now);
      if (state.drawRound < s.maxDraws && anyActive(state)) {
        state.phase = 'decide';
        state.phaseEndsAt = now + s.decideSeconds * 1000;
      } else {
        settleHand(state);
        state.phase = 'settle';
        state.phaseEndsAt = now + s.revealSeconds * 1000;
      }
      break;
    case 'decide':
      resolveDraws(state);
      state.drawRound++;
      state.phase = 'trade';
      state.phaseEndsAt = now + s.drawTradeSeconds * 1000;
      refreshFairAndQuotes(state, now);
      break;
    case 'settle':
      if (state.hand >= s.hands) {
        state.status = 'finished';
        state.phaseEndsAt = null;
        state.pausedRemainingMs = null;
      } else {
        startHand(state, now);
      }
      break;
  }
}

export function tick(state: ThrowState, now: number): boolean {
  if (state.status !== 'running' || state.phaseEndsAt === null || now < state.phaseEndsAt) return false;
  endPhase(state, now);
  return true;
}

// ---------------------------------------------------------------- player actions

export type ThrowAction =
  | { type: 'order'; seat: number; side: 'buy' | 'sell'; price: number; qty: number; ioc?: boolean }
  | { type: 'cancel'; orderId: number }
  | { type: 'cancelAll'; seat?: number }
  | { type: 'decide'; choice: 'hit' | 'stand' };

export function applyAction(state: ThrowState, pid: PlayerId, action: ThrowAction, now: number): OrderResult {
  const ti = state.playerTable[pid];
  if (ti === undefined) return { ok: false, error: 'You are not in this round.' };
  const t = state.tables[ti];
  if (state.status === 'finished') return { ok: false, error: 'The round is over.' };
  switch (action?.type) {
    case 'order': {
      if (state.status === 'paused') return { ok: false, error: 'Paused.' };
      if (!tradingOpen(state)) return { ok: false, error: 'Trading is closed during the reveal.' };
      const side = action.side === 'sell' ? 'sell' : action.side === 'buy' ? 'buy' : null;
      if (!side) return { ok: false, error: 'Side must be buy or sell.' };
      return submitOrder(state, t, pid, Number(action.seat), side, Number(action.price), Number(action.qty), !!action.ioc, now);
    }
    case 'cancel': {
      const n = cancelWhere(t, (o) => o.pid === pid && o.id === Number(action.orderId));
      return n ? { ok: true } : { ok: false, error: 'That order is gone (filled or cancelled).' };
    }
    case 'cancelAll': {
      const seat = action.seat === undefined || action.seat === null ? null : Number(action.seat);
      cancelWhere(t, (o, i) => o.pid === pid && (seat === null || i === seat));
      return { ok: true };
    }
    case 'decide': {
      if (state.status === 'paused') return { ok: false, error: 'Paused.' };
      if (state.phase !== 'decide') return { ok: false, error: 'Decisions are made in the draw phase.' };
      const seat = t.seats[state.playerSeat[pid]];
      if (!isActive(state, seat)) return { ok: false, error: 'Your seat is done for this hand.' };
      if (action.choice !== 'hit' && action.choice !== 'stand') return { ok: false, error: 'Choose hit or stand.' };
      seat.decision = action.choice;
      return { ok: true };
    }
    default:
      return { ok: false, error: 'Unknown action.' };
  }
}

// ---------------------------------------------------------------- control

export function pause(state: ThrowState, now: number): void {
  if (state.status !== 'running') return;
  state.pausedRemainingMs = Math.max(0, (state.phaseEndsAt ?? now) - now);
  state.phaseEndsAt = null;
  state.status = 'paused';
}

export function resume(state: ThrowState, now: number): void {
  if (state.status !== 'paused') return;
  state.phaseEndsAt = now + Math.max(state.pausedRemainingMs ?? 0, 3000);
  state.pausedRemainingMs = null;
  state.status = 'running';
}

/** Stop now. A hand that hasn't settled is thrown away: everyone goes back to their cash before it. */
export function finishNow(state: ThrowState): void {
  if (state.status === 'finished') return;
  if (state.phase !== 'settle') {
    for (const t of state.tables) {
      cancelWhere(t, () => true);
      t.cash = { ...t.handStartCash };
      for (const id of Object.keys(t.pos)) t.pos[id] = t.seats.map(() => 0);
    }
  }
  state.status = 'finished';
  state.phaseEndsAt = null;
  state.pausedRemainingMs = null;
  state.endedEarly = true;
}

const PHASE_KEYS: Record<string, keyof ThrowSettings> = {
  trade: 'tradeSeconds',
  decide: 'decideSeconds',
  drawTrade: 'drawTradeSeconds',
  reveal: 'revealSeconds',
};

export function hostCommand(state: ThrowState, cmd: string, args: unknown, now: number): { ok: boolean; error?: string } {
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
      if (!key) return { ok: false, error: 'Phase must be trade, decide, drawTrade or reveal.' };
      if (!Number.isFinite(sec) || sec < 3 || sec > 300) return { ok: false, error: 'Seconds must be 3-300.' };
      (state.settings[key] as number) = sec;
      return { ok: true };
    }
    default:
      return { ok: false, error: `Unknown command ${cmd}` };
  }
}

// ---------------------------------------------------------------- scoring

/**
 * pnl = cash over the settled hands. With separate deals (default) score = pnl. With duplicate deals
 * and 2+ tables, score is duplicate-adjusted: each hand you're compared with everyone who owned the
 * same seat index at another table (same cards).
 */
export function results(state: ThrowState): Record<PlayerId, PlayerResult> {
  const out: Record<PlayerId, PlayerResult> = {};
  for (const t of state.tables) for (const h of t.humans) out[h] = { pnl: t.cash[h], score: 0 };
  const dup = state.settings.dealMode === 'duplicate' && state.settings.duplicateScoring && state.tables.length >= 2;
  for (const log of state.handLog) {
    const ids = Object.keys(log.pnl);
    const meanAll = ids.reduce((a, id) => a + log.pnl[id], 0) / Math.max(1, ids.length);
    for (const id of ids) {
      if (!out[id]) continue;
      if (!dup) {
        out[id].score += log.pnl[id];
        continue;
      }
      const group = ids.filter((x) => log.seatOf[x] === log.seatOf[id]);
      const base = group.length >= 2 ? group.reduce((a, x) => a + log.pnl[x], 0) / group.length : meanAll;
      out[id].score += log.pnl[id] - base;
    }
  }
  for (const id of Object.keys(out)) {
    out[id].pnl = Math.round(out[id].pnl * 100) / 100;
    out[id].score = Math.round(out[id].score * 100) / 100;
  }
  return out;
}

// ---------------------------------------------------------------- views

function phaseLabel(state: ThrowState): string {
  if (state.status === 'finished') return 'Round over';
  if (state.phase === 'settle') return 'Reveal';
  if (state.phase === 'decide') return `Draw ${state.drawRound + 1}: hit or stand?`;
  return state.drawRound === 0 ? 'Opening trade' : `Trading after draw ${state.drawRound}`;
}

function timing(state: ThrowState) {
  return {
    status: state.status,
    phase: state.phase,
    phaseLabel: phaseLabel(state),
    hand: state.hand,
    hands: state.settings.hands,
    drawRound: state.drawRound,
    maxDraws: state.settings.maxDraws,
    phaseEndsAt: state.phaseEndsAt,
    pausedRemainingMs: state.pausedRemainingMs,
    endedEarly: state.endedEarly,
  };
}

function publicRules(s: ThrowSettings) {
  return {
    seats: s.seats,
    hands: s.hands,
    hiddenCards: s.hiddenCards,
    dealMode: s.dealMode,
    maxDraws: s.maxDraws,
    maxPosition: s.maxPosition,
    maxOrderQty: s.maxOrderQty,
    ownShortLimit: s.ownShortLimit,
    ownerBonus: s.ownerBonus,
    form4: s.form4,
    houseMM: s.houseMM,
    announceBusts: s.announceBusts,
    tradeSeconds: s.tradeSeconds,
    decideSeconds: s.decideSeconds,
    drawTradeSeconds: s.drawTradeSeconds,
  };
}

interface Level {
  price: number;
  qty: number;
  mine: number;
}

function levels(orders: Order[], pid: string | null, depth: number): Level[] {
  const out: Level[] = [];
  for (const o of orders) {
    const last = out[out.length - 1];
    if (last && last.price === o.price) {
      last.qty += o.qty;
      if (o.pid === pid) last.mine += o.qty;
    } else {
      if (out.length >= depth) break;
      out.push({ price: o.price, qty: o.qty, mine: o.pid === pid ? o.qty : 0 });
    }
  }
  return out;
}

function revealed(state: ThrowState): boolean {
  return state.phase === 'settle' || state.status === 'finished';
}

function resultView(state: ThrowState, t: TableState) {
  const r = t.lastResult;
  if (!r) return null;
  return {
    hand: r.hand,
    winners: r.winners,
    totals: r.totals,
    busted: r.busted,
    hidden: r.hidden.map((h) => h.map(cardCode)),
    pay: r.pay,
    owners: r.owners.map((o) => (o ? { id: o, name: state.names[o] } : null)),
    ownerPos: r.ownerPos,
    suspectedThrow: r.suspectedThrow,
    bonus: r.bonus,
  };
}

function marketSummary(t: TableState, seat: number) {
  const b = t.books[seat];
  const bestBid = b.bids[0]?.price ?? null;
  const bestAsk = b.asks[0]?.price ?? null;
  const mid = bestBid !== null && bestAsk !== null ? (bestBid + bestAsk) / 2 : null;
  return { bestBid, bestAsk, last: t.lastPrice[seat], implied: mid ?? t.lastPrice[seat] };
}

function arb(t: TableState) {
  const bids = t.books.map((b) => b.bids[0]?.price ?? null);
  const asks = t.books.map((b) => b.asks[0]?.price ?? null);
  return {
    sumBids: bids.every((x) => x !== null) ? bids.reduce((a, x) => a + (x as number), 0) : null,
    sumAsks: asks.every((x) => x !== null) ? asks.reduce((a, x) => a + (x as number), 0) : null,
  };
}

export function playerView(state: ThrowState, pid: PlayerId) {
  const ti = state.playerTable[pid];
  if (ti === undefined) return null;
  const t = state.tables[ti];
  const s = state.settings;
  const mySeat = state.playerSeat[pid];
  const open = revealed(state);
  const seats = t.seats.map((seat, i) => {
    const mine = i === mySeat;
    const showHidden = mine || open;
    const cards = seatCards(state, i, t);
    const visible = [t.deal.up[i], ...seat.drawn];
    const tot = handTotal(cards);
    return {
      index: i,
      owner: seat.owner ? { id: seat.owner, name: state.names[seat.owner] } : null,
      mine,
      up: cardCode(t.deal.up[i]),
      hidden: showHidden ? t.deal.hidden[i].map(cardCode) : null,
      drawn: seat.drawn.map(cardCode),
      active: isActive(state, seat) && state.status !== 'finished',
      busted: showHidden || s.announceBusts ? seat.busted : null,
      showing: handTotal(visible).total,
      total: showHidden ? tot.total : null,
      soft: showHidden ? tot.soft : null,
      myDecision: mine && state.phase === 'decide' ? seat.decision : null,
      ...marketSummary(t, i),
      bids: levels(t.books[i].bids, pid, 3),
      asks: levels(t.books[i].asks, pid, 3),
      myPos: t.pos[pid][i],
      myOrders: [...t.books[i].bids, ...t.books[i].asks].filter((o) => o.pid === pid).map((o) => ({ id: o.id, side: o.side, price: o.price, qty: o.qty })),
      cap: capacity(state, t, pid, i),
    };
  });
  const myHistory = state.handLog.map((h) => ({ hand: h.hand, pnl: h.pnl[pid] ?? 0 }));
  return {
    type: 'throw' as const,
    ...timing(state),
    rules: publicRules(s),
    me: pid,
    table: { label: t.label, index: t.index },
    mySeat,
    seats,
    ...arb(t),
    cash: t.cash[pid],
    roundPnl: t.handStartCash[pid],
    handCash: t.cash[pid] - t.handStartCash[pid],
    canTrade: tradingOpen(state),
    canDecide: state.phase === 'decide' && state.status === 'running' && isActive(state, t.seats[mySeat]),
    tape: t.tape
      .filter((x) => x.hand === state.hand)
      .slice(-12)
      .reverse()
      .map((x) => ({ id: x.id, seat: x.seat, price: x.price, qty: x.qty, at: x.at, mine: x.buyer === pid ? 'buy' : x.seller === pid ? 'sell' : null })),
    form4: s.form4 === 'phase' ? t.form4 : [],
    result: open ? resultView(state, t) : null,
    myHistory,
    final:
      state.status === 'finished'
        ? (() => {
            const res = results(state);
            return {
              pnl: res[pid]?.pnl ?? 0,
              score: res[pid]?.score ?? 0,
              table: t.humans.map((h) => ({ id: h, name: state.names[h], pnl: res[h].pnl, score: res[h].score })).sort((a, b) => b.score - a.score),
            };
          })()
        : null,
  };
}

export function screenView(state: ThrowState) {
  const open = revealed(state);
  const tables = state.tables.map((t) => ({
    label: t.label,
    seats: t.seats.map((seat, i) => ({
      index: i,
      ownerName: seat.owner ? state.names[seat.owner] : null,
      up: cardCode(t.deal.up[i]),
      drawn: seat.drawn.map(cardCode),
      hidden: open ? t.deal.hidden[i].map(cardCode) : null,
      active: isActive(state, seat) && state.status !== 'finished',
      busted: open || state.settings.announceBusts ? seat.busted : null,
      showing: handTotal([t.deal.up[i], ...seat.drawn]).total,
      total: open ? handTotal(seatCards(state, i, t)).total : null,
      ...marketSummary(t, i),
    })),
    ...arb(t),
    form4: state.settings.form4 === 'phase' ? t.form4.slice(-1)[0] ?? null : null,
    result: open ? resultView(state, t) : null,
  }));
  const tape = state.tables
    .flatMap((t) => t.tape.filter((x) => x.hand === state.hand).map((x) => ({ id: x.id, table: t.label, seat: x.seat, price: x.price, qty: x.qty, at: x.at })))
    .sort((a, b) => b.at - a.at || b.id - a.id)
    .slice(0, 14);
  let leaderboard: { id: string; name: string; table: string; pnl: number; score: number }[] | null = null;
  if (state.status === 'finished') {
    const res = results(state);
    leaderboard = state.tables
      .flatMap((t) => t.humans.map((h) => ({ id: h, name: state.names[h], table: t.label, pnl: res[h].pnl, score: res[h].score })))
      .sort((a, b) => b.score - a.score);
  }
  return { type: 'throw' as const, ...timing(state), rules: publicRules(state.settings), tables, tape, leaderboard };
}

export function hostView(state: ThrowState) {
  return {
    type: 'throw' as const,
    ...timing(state),
    settings: state.settings,
    mcMs: state.mcMs,
    tables: state.tables.map((t) => ({
      label: t.label,
      humans: t.humans.map((h) => ({ id: h, name: state.names[h], seat: state.playerSeat[h] })),
      seats: t.seats.map((seat, i) => {
        const cards = seatCards(state, i, t);
        return {
          index: i,
          owner: seat.owner ? { id: seat.owner, name: state.names[seat.owner] } : null,
          up: cardCode(t.deal.up[i]),
          hidden: t.deal.hidden[i].map(cardCode),
          drawn: seat.drawn.map(cardCode),
          pile: t.deal.piles[i].slice(seat.drawn.length).map(cardCode),
          total: handTotal(cards).total,
          active: isActive(state, seat),
          busted: seat.busted,
          decision: seat.decision,
          fair: Math.round(t.fair[i] * 10) / 10,
          ...marketSummary(t, i),
          orders: [...t.books[i].bids, ...t.books[i].asks].map((o) => ({ ...o, name: o.pid === HOUSE ? 'House MM' : state.names[o.pid] })),
        };
      }),
      positions: [...t.humans, HOUSE].map((id) => ({
        id,
        name: id === HOUSE ? 'House MM' : state.names[id],
        pos: t.pos[id],
        cash: Math.round(t.cash[id] * 100) / 100,
        handCash: Math.round((t.cash[id] - t.handStartCash[id]) * 100) / 100,
      })),
      ...arb(t),
      tape: t.tape
        .slice(-20)
        .reverse()
        .map((x) => ({ ...x, buyerName: x.buyer === HOUSE ? 'House MM' : state.names[x.buyer], sellerName: x.seller === HOUSE ? 'House MM' : state.names[x.seller] })),
      form4: t.form4,
      result: resultView(state, t),
      houseCash: Math.round(t.cash[HOUSE] * 100) / 100,
    })),
    handLog: state.handLog,
    standings: results(state),
  };
}
