// Types shared by the server and the browser client.

export type PlayerId = string;

/** One field in a game's settings form. The host dashboard renders these automatically. */
export type SettingField =
  | {
      key: string;
      label: string;
      type: 'number';
      min?: number;
      max?: number;
      step?: number;
      section?: string;
      help?: string;
    }
  | { key: string; label: string; type: 'boolean'; section?: string; help?: string }
  | {
      key: string;
      label: string;
      type: 'select';
      options: { value: string; label: string }[];
      section?: string;
      help?: string;
    };

export interface Preset {
  id: string;
  name: string;
  description: string;
  practice: boolean;
  settings: Record<string, unknown>;
}

export interface GameMeta {
  id: string;
  name: string;
  tagline: string;
  available: boolean;
  settingsSchema: SettingField[];
  presets: Preset[];
  lineupLabel: string; // "Group", "Table", ...
}

export interface Lineup {
  groups: PlayerId[][];
  labels: string[];
}

export type RoundStatus = 'running' | 'paused' | 'finished' | 'aborted';

export interface RoundSummary {
  id: string;
  gameId: string;
  gameName: string;
  label: string;
  practice: boolean;
  status: RoundStatus;
  startedAt: number;
  endedAt: number | null;
  participants: PlayerId[];
}

export interface PlayerResult {
  pnl: number;
  score: number;
}

export interface StandingsCell {
  score: number;
  pnl: number;
  rank: number;
  rankPoints: number;
}

export interface StandingsRow {
  playerId: PlayerId;
  name: string;
  perGame: Record<string, StandingsCell | null>;
  total: number;
  rank: number;
}

export interface StandingsView {
  games: { gameId: string; name: string; scoredRounds: number; weight: number }[];
  rows: StandingsRow[];
}

export type ScreenMode = 'auto' | 'lobby' | 'standings';

export interface PlayerPayload {
  kind: 'player';
  serverNow: number;
  me: { id: PlayerId; name: string; sittingOut: boolean } | null;
  round: RoundSummary | null;
  inRound: boolean;
  game: unknown;
  standings: StandingsView;
}

export interface HostPlayerInfo {
  id: PlayerId;
  name: string;
  connected: boolean;
  sittingOut: boolean;
  joinedAt: number;
}

export interface DraftRound {
  gameId: string;
  presetId: string;
  label: string;
  practice: boolean;
  settings: Record<string, unknown>;
  lineup: Lineup;
}

export interface HostRoundInfo extends RoundSummary {
  presetId: string;
  results: Record<PlayerId, PlayerResult> | null;
  lineup: Lineup;
}

export interface HostPayload {
  kind: 'host';
  serverNow: number;
  eventId: string;
  isEmpty: boolean;
  players: HostPlayerInfo[];
  games: GameMeta[];
  draft: DraftRound | null;
  current: HostRoundInfo | null;
  rounds: HostRoundInfo[];
  game: unknown;
  standings: StandingsView;
  screenMode: ScreenMode;
  notice: string | null;
}

export interface ScreenPayload {
  kind: 'screen';
  serverNow: number;
  mode: ScreenMode;
  round: RoundSummary | null;
  game: unknown;
  standings: StandingsView;
  players: { name: string; connected: boolean }[];
}

export type ViewPayload = PlayerPayload | HostPayload | ScreenPayload;

export interface Ack<T = unknown> {
  ok: boolean;
  error?: string;
  data?: T;
}

export type HelloRequest =
  | { role: 'player'; token?: string }
  | { role: 'host'; key: string }
  | { role: 'screen' };
