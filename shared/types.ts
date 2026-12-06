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

/** 'briefing': the round exists and players read its rules; the clock starts when the host begins it. */
export type RoundStatus = 'briefing' | 'running' | 'paused' | 'finished' | 'aborted';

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

/** What the projector shows. Overall standings are never sent to the projector (host only). */
export type ScreenMode = 'auto' | 'lobby';

/** One finished round, from one player's point of view (their own result only). */
export interface MyRoundResult {
  roundId: string;
  gameName: string;
  label: string;
  practice: boolean;
  pnl: number;
  /** Rank by score within that round (ties share the best rank), out of `of` players. */
  rank: number;
  of: number;
}

/**
 * A player's view. Deliberately has NO overall standings: players see their own result in each
 * round, and the host keeps the overall ranking private for the final reveal.
 */
export interface PlayerPayload {
  kind: 'player';
  serverNow: number;
  me: { id: PlayerId; name: string; sittingOut: boolean } | null;
  round: RoundSummary | null;
  inRound: boolean;
  game: unknown;
  /** During a briefing: has this player said they've read the rules? */
  ready: boolean;
  myRounds: MyRoundResult[];
  chat: PlayerChatView | null;
}

export interface HostPlayerInfo {
  id: PlayerId;
  name: string;
  connected: boolean;
  sittingOut: boolean;
  joinedAt: number;
  /** A practice bot added from the host page. */
  bot: boolean;
}

// ---- chat: one room for everyone, private messages between any two players, host announcements

export interface ChatMessage {
  id: number;
  from: PlayerId | 'host';
  fromName: string;
  to: 'room' | PlayerId;
  text: string;
  at: number;
  announce?: boolean;
}

export interface ChatSettings {
  enabled: boolean;
  dms: boolean;
}

/** A player's chat: the room plus only their own private conversations. */
export interface PlayerChatView {
  settings: ChatSettings;
  room: ChatMessage[];
  threads: { withId: PlayerId; withName: string; messages: ChatMessage[] }[];
  people: { id: PlayerId; name: string; online: boolean }[];
}

export interface HostChatView {
  settings: ChatSettings;
  room: ChatMessage[];
  dms: { a: string; b: string; messages: ChatMessage[] }[];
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
  /** Players who pressed "I've read it" during the briefing. */
  ready: PlayerId[];
  results: Record<PlayerId, PlayerResult> | null;
  lineup: Lineup;
}

export interface HostPayload {
  kind: 'host';
  serverNow: number;
  eventId: string;
  isEmpty: boolean;
  /** Why the event is empty: 'boot' = the server started with nothing saved (e.g. a restart). */
  emptyReason: 'boot' | 'reset' | null;
  players: HostPlayerInfo[];
  games: GameMeta[];
  draft: DraftRound | null;
  current: HostRoundInfo | null;
  rounds: HostRoundInfo[];
  game: unknown;
  standings: StandingsView;
  screenMode: ScreenMode;
  notice: string | null;
  chat: HostChatView;
}

export interface ScreenPayload {
  kind: 'screen';
  serverNow: number;
  mode: ScreenMode;
  round: RoundSummary | null;
  game: unknown;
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
