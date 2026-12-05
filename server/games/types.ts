import type { GameMeta, Lineup, PlayerId, PlayerResult } from '../../shared/types.js';
import type { PairCounts } from '../grouping.js';
import type { RngState } from '../rng.js';

export interface ActionResult {
  ok: boolean;
  error?: string;
}

export interface CreateArgs<Cfg> {
  settings: Cfg;
  lineup: Lineup;
  names: Record<PlayerId, string>;
  seed: number;
  now: number;
}

/**
 * A game plug-in. The game state must be plain JSON (no classes, Maps or functions) so the hub can
 * snapshot it to disk and restore it exactly; keep RNG state inside it (see rng.ts).
 * All timing is driven by `tick(now)` and deadlines stored in the state, never by setTimeout.
 */
export interface GameModule<S = any, Cfg = any> {
  meta: GameMeta;
  /** Fill in defaults / clamp values from a (possibly partial or hand-edited) settings object. */
  normalizeSettings(raw: Record<string, unknown>): Cfg;
  /** Propose groups/tables for these players. */
  makeLineup(players: PlayerId[], settings: Cfg, pairCounts: PairCounts, rng: RngState): Lineup;
  /** Settings keys that affect the lineup; changing one on the host dashboard regroups. Default ['groupSize']. */
  lineupKeys?: string[];
  create(args: CreateArgs<Cfg>): S;
  /** Advance time. Return true if anything visible changed. */
  tick(state: S, now: number): boolean;
  action(state: S, playerId: PlayerId, action: unknown, now: number): ActionResult;
  hostCommand(state: S, cmd: string, args: unknown, now: number): ActionResult;
  pause(state: S, now: number): void;
  resume(state: S, now: number): void;
  /** Stop the game early, keeping whatever has been resolved so far. */
  finishNow(state: S, now: number): void;
  isFinished(state: S): boolean;
  results(state: S): Record<PlayerId, PlayerResult>;
  playerView(state: S, playerId: PlayerId, now: number): unknown;
  hostView(state: S, now: number): unknown;
  screenView(state: S, now: number): unknown;
}
