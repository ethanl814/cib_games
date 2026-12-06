import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type {
  Ack,
  ChatMessage,
  ChatSettings,
  HostChatView,
  PlayerChatView,
  MyRoundResult,
  DraftRound,
  HelloRequest,
  HostPayload,
  HostRoundInfo,
  Lineup,
  PlayerId,
  PlayerPayload,
  PlayerResult,
  RoundStatus,
  RoundSummary,
  ScreenMode,
  ScreenPayload,
  StandingsView,
  ViewPayload,
} from '../shared/types.js';
import { GAMES, allGameMeta } from './games/registry.js';
import type { GameModule } from './games/types.js';
import { type PairCounts, pairKey, recordPairs } from './grouping.js';
import { makeRng, newSeed } from './rng.js';
import { computeStandings } from './standings.js';

export const SNAPSHOT_VERSION = 1;
/**
 * Deadlines are enforced this long after the time players see, so an action sent just before the
 * bell from a slower laptop or network still counts. Countdowns everywhere show the real deadline.
 */
export const LATENCY_GRACE_MS = 250;
const MAX_PLAYERS = 200;

export interface PlayerRec {
  id: PlayerId;
  name: string;
  pinSalt: string;
  pinHash: string;
  token: string;
  joinedAt: number;
  sittingOut: boolean;
  removed: boolean;
}

export interface RoundRec {
  id: string;
  gameId: string;
  presetId: string;
  label: string;
  practice: boolean;
  settings: Record<string, unknown>;
  lineup: Lineup;
  participants: PlayerId[];
  status: RoundStatus;
  startedAt: number;
  endedAt: number | null;
  seed: number;
  state: unknown;
  results: Record<PlayerId, PlayerResult> | null;
  /** Players who said they've read the briefing. */
  ready?: PlayerId[];
}

export interface HubSnapshot {
  version: number;
  eventId: string;
  createdAt: number;
  savedAt: number;
  players: PlayerRec[];
  pairCounts: PairCounts;
  rounds: RoundRec[];
  currentRoundId: string | null;
  draft: DraftRound | null;
  screenMode: ScreenMode;
  weights: Record<string, number>;
  /** Optional in older backups. */
  chat?: { nextId: number; room: ChatMessage[]; dms: Record<string, ChatMessage[]> };
  chatSettings?: ChatSettings;
  /** Players created as practice bots from the host page. */
  bots?: PlayerId[];
}

const MAX_ROOM = 200;
const MAX_THREAD = 100;
const CHAT_GAP_MS = 500;

interface Session {
  role: 'player' | 'host' | 'screen' | null;
  playerId: PlayerId | null;
}

function hash(s: string): string {
  return createHash('sha256').update(s).digest('hex');
}

function id(prefix: string): string {
  return prefix + randomBytes(5).toString('hex');
}

function emptySnapshot(now: number): HubSnapshot {
  return {
    version: SNAPSHOT_VERSION,
    eventId: id('ev_'),
    createdAt: now,
    savedAt: now,
    players: [],
    pairCounts: {},
    rounds: [],
    currentRoundId: null,
    draft: null,
    screenMode: 'auto',
    weights: {},
    chat: { nextId: 1, room: [], dms: {} },
    chatSettings: { enabled: true, dms: true },
    bots: [],
  };
}

export function cleanName(raw: unknown): string {
  return String(raw ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 24);
}

export class Hub {
  data: HubSnapshot;
  /** Increments on every change; the server uses it to decide when to save and push views. */
  rev = 0;
  notice: string | null = null;
  /** 'boot' until something is loaded or created; 'reset' after an explicit reset. */
  emptyReason: 'boot' | 'reset' | null = 'boot';
  private sessions = new Map<string, Session>();
  private hostKeyHash: string;
  private now: () => number;

  constructor(opts: { hostKey: string; now?: () => number }) {
    this.now = opts.now ?? Date.now;
    this.hostKeyHash = hash(opts.hostKey);
    this.data = emptySnapshot(this.now());
  }

  // ------------------------------------------------------------ persistence

  snapshot(): HubSnapshot {
    return { ...this.data, savedAt: this.now() };
  }

  /** Load a saved event. A live round is paused so the host can resume it deliberately. */
  restore(snap: HubSnapshot, reason: string): void {
    if (!snap || snap.version !== SNAPSHOT_VERSION || !Array.isArray(snap.players)) throw new Error('Not a valid cib_games backup.');
    this.data = { ...emptySnapshot(this.now()), ...snap };
    this.data.chat ??= { nextId: 1, room: [], dms: {} };
    this.data.chatSettings ??= { enabled: true, dms: true };
    this.data.bots ??= [];
    this.emptyReason = null;
    // older backups may carry a projector mode that no longer exists (e.g. 'standings')
    if (!['auto', 'lobby'].includes(this.data.screenMode)) this.data.screenMode = 'auto';
    const cur = this.currentRound();
    if (cur && cur.status === 'running') {
      const mod = GAMES[cur.gameId];
      mod.pause(cur.state, this.now());
      cur.status = 'paused';
      this.notice = `${reason} The round was paused; press Resume when everyone is back.`;
    } else {
      this.notice = reason;
    }
    // sessions for players that no longer exist lose their identity
    for (const s of this.sessions.values()) {
      if (s.playerId && !this.player(s.playerId)) s.playerId = null;
    }
    this.touch();
  }

  isEmpty(): boolean {
    return this.data.players.length === 0 && this.data.rounds.length === 0;
  }

  touch(): void {
    this.rev++;
  }

  // ------------------------------------------------------------ lookups

  player(pid: PlayerId): PlayerRec | undefined {
    return this.data.players.find((p) => p.id === pid && !p.removed);
  }

  activePlayers(): PlayerRec[] {
    return this.data.players.filter((p) => !p.removed);
  }

  currentRound(): RoundRec | undefined {
    return this.data.rounds.find((r) => r.id === this.data.currentRoundId);
  }

  liveRound(): RoundRec | undefined {
    const r = this.currentRound();
    return r && (r.status === 'briefing' || r.status === 'running' || r.status === 'paused') ? r : undefined;
  }

  isHost(sid: string): boolean {
    return this.sessions.get(sid)?.role === 'host';
  }

  isConnected(pid: PlayerId): boolean {
    for (const s of this.sessions.values()) if (s.playerId === pid) return true;
    return false;
  }

  sessionIds(): string[] {
    return [...this.sessions.keys()];
  }

  // ------------------------------------------------------------ sessions

  connect(sid: string): void {
    this.sessions.set(sid, { role: null, playerId: null });
  }

  disconnect(sid: string): void {
    const s = this.sessions.get(sid);
    this.sessions.delete(sid);
    if (s?.playerId) this.touch();
  }

  hello(sid: string, req: HelloRequest): Ack<{ playerId?: string; name?: string }> {
    const s = this.sessions.get(sid);
    if (!s) return { ok: false, error: 'No session.' };
    if (req?.role === 'host') {
      const given = Buffer.from(hash(String(req.key ?? '')));
      if (!timingSafeEqual(given, Buffer.from(this.hostKeyHash))) {
        s.role = null;
        return { ok: false, error: 'Wrong host key.' };
      }
      s.role = 'host';
      s.playerId = null;
      return { ok: true };
    }
    if (req?.role === 'screen') {
      s.role = 'screen';
      s.playerId = null;
      return { ok: true };
    }
    if (req?.role === 'player') {
      s.role = 'player';
      const p = req.token ? this.data.players.find((x) => x.token === req.token && !x.removed) : undefined;
      if (!p) {
        s.playerId = null;
        return { ok: false, error: req.token ? 'Session expired. Please join again.' : 'Not joined yet.' };
      }
      s.playerId = p.id;
      this.touch();
      return { ok: true, data: { playerId: p.id, name: p.name } };
    }
    return { ok: false, error: 'Unknown role.' };
  }

  join(sid: string, req: { name?: unknown; pin?: unknown }): Ack<{ token: string; playerId: string; name: string }> {
    const s = this.sessions.get(sid);
    if (!s || s.role !== 'player') return { ok: false, error: 'Connect as a player first.' };
    const name = cleanName(req?.name);
    const pin = String(req?.pin ?? '').trim();
    if (name.length < 2) return { ok: false, error: 'Name must be at least 2 characters.' };
    if (!/^\d{4}$/.test(pin)) return { ok: false, error: 'PIN must be exactly 4 digits.' };
    const existing = this.activePlayers().find((p) => p.name.toLowerCase() === name.toLowerCase());
    if (existing) {
      if (hash(existing.pinSalt + pin) !== existing.pinHash) {
        return { ok: false, error: 'That name is taken. If it’s you, check your PIN (the host can reset it).' };
      }
      s.playerId = existing.id;
      this.touch();
      return { ok: true, data: { token: existing.token, playerId: existing.id, name: existing.name } };
    }
    if (this.activePlayers().length >= MAX_PLAYERS) return { ok: false, error: 'The game is full.' };
    const salt = randomBytes(8).toString('hex');
    const p: PlayerRec = {
      id: id('p_'),
      name,
      pinSalt: salt,
      pinHash: hash(salt + pin),
      token: randomBytes(24).toString('hex'),
      joinedAt: this.now(),
      sittingOut: false,
      removed: false,
    };
    this.data.players.push(p);
    s.playerId = p.id;
    this.touch();
    return { ok: true, data: { token: p.token, playerId: p.id, name: p.name } };
  }

  // ------------------------------------------------------------ chat

  private lastChatAt = new Map<PlayerId, number>();

  private chatStore() {
    return (this.data.chat ??= { nextId: 1, room: [], dms: {} });
  }

  chatSettings(): ChatSettings {
    return (this.data.chatSettings ??= { enabled: true, dms: true });
  }

  /** A player sends to the room or privately to one other player. */
  chat(sid: string, req: { to?: unknown; text?: unknown }): Ack {
    const s = this.sessions.get(sid);
    const me = s?.playerId ? this.player(s.playerId) : undefined;
    if (!me) return { ok: false, error: 'Join first.' };
    const settings = this.chatSettings();
    if (!settings.enabled) return { ok: false, error: 'The host has turned chat off.' };
    const text = String(req?.text ?? '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 300);
    if (!text) return { ok: false, error: 'Empty message.' };
    const now = this.now();
    if (now - (this.lastChatAt.get(me.id) ?? 0) < CHAT_GAP_MS) return { ok: false, error: 'Slow down a little.' };
    const to = String(req?.to ?? 'room');
    const store = this.chatStore();
    const msg: ChatMessage = { id: store.nextId++, from: me.id, fromName: me.name, to: 'room', text, at: now };
    if (to === 'room') {
      store.room.push(msg);
      if (store.room.length > MAX_ROOM) store.room.splice(0, store.room.length - MAX_ROOM);
    } else {
      if (!settings.dms) return { ok: false, error: 'Private messages are off right now.' };
      const other = this.player(to);
      if (!other || other.id === me.id) return { ok: false, error: 'No such player.' };
      msg.to = other.id;
      const key = pairKey(me.id, other.id);
      const thread = (store.dms[key] ??= []);
      thread.push(msg);
      if (thread.length > MAX_THREAD) thread.splice(0, thread.length - MAX_THREAD);
    }
    this.lastChatAt.set(me.id, now);
    this.touch();
    return { ok: true };
  }

  private playerChat(pid: PlayerId): PlayerChatView {
    const store = this.chatStore();
    const threads: PlayerChatView['threads'] = [];
    for (const [key, messages] of Object.entries(store.dms)) {
      const [a, b] = key.split('|');
      if (a !== pid && b !== pid) continue;
      const withId = a === pid ? b : a;
      const other = this.player(withId);
      if (!other || messages.length === 0) continue;
      threads.push({ withId, withName: other.name, messages: messages.slice(-60) });
    }
    threads.sort((x, y) => (y.messages.at(-1)?.at ?? 0) - (x.messages.at(-1)?.at ?? 0));
    return {
      settings: this.chatSettings(),
      room: store.room.slice(-80),
      threads,
      people: this.activePlayers()
        .filter((p) => p.id !== pid)
        .map((p) => ({ id: p.id, name: p.name, online: this.isConnected(p.id) }))
        .sort((x, y) => x.name.localeCompare(y.name)),
    };
  }

  private hostChat(): HostChatView {
    const store = this.chatStore();
    const name = (id: string) => this.player(id)?.name ?? '(left)';
    return {
      settings: this.chatSettings(),
      room: store.room.slice(-150),
      dms: Object.entries(store.dms)
        .filter(([, m]) => m.length > 0)
        .map(([key, messages]) => {
          const [a, b] = key.split('|');
          return { a: name(a), b: name(b), messages: messages.slice(-60) };
        })
        .sort((x, y) => (y.messages.at(-1)?.at ?? 0) - (x.messages.at(-1)?.at ?? 0)),
    };
  }

  // ------------------------------------------------------------ practice bots

  markBot(pid: PlayerId): void {
    (this.data.bots ??= []).push(pid);
    this.touch();
  }

  /** Remove every practice-bot player. Refused while a live round includes one. */
  removeBots(): Ack {
    const ids = new Set(this.data.bots ?? []);
    if (ids.size === 0) return { ok: true };
    const live = this.liveRound();
    if (live && live.participants.some((p) => ids.has(p))) return { ok: false, error: 'Bots are playing in the live round. End it first.' };
    for (const p of this.data.players) if (ids.has(p.id)) p.removed = true;
    for (const s of this.sessions.values()) if (s.playerId && ids.has(s.playerId)) s.playerId = null;
    if (this.data.draft) this.data.draft.lineup.groups = this.data.draft.lineup.groups.map((g) => g.filter((x) => !ids.has(x))).filter((g) => g.length > 0);
    this.data.bots = [];
    this.touch();
    return { ok: true };
  }

  logout(sid: string): Ack {
    const s = this.sessions.get(sid);
    if (s) s.playerId = null;
    this.touch();
    return { ok: true };
  }

  // ------------------------------------------------------------ gameplay

  playerAction(sid: string, req: { roundId?: string; action?: unknown }): Ack {
    const s = this.sessions.get(sid);
    if (!s?.playerId) return { ok: false, error: 'Join first.' };
    const r = this.currentRound();
    if (!r || (req?.roundId && req.roundId !== r.id)) return { ok: false, error: 'That round is no longer active.' };
    if (r.status === 'briefing') return { ok: false, error: 'The round starts when the host says go. Read the briefing first.' };
    if (r.status !== 'running' && r.status !== 'paused') return { ok: false, error: 'The round is over.' };
    if (!r.participants.includes(s.playerId)) return { ok: false, error: 'You are not in this round.' };
    const res = GAMES[r.gameId].action(r.state, s.playerId, req?.action, this.now());
    if (res.ok) {
      this.touch();
      this.checkFinished(r);
    }
    return res;
  }

  /** A player says they've read the briefing. */
  ready(sid: string): Ack {
    const s = this.sessions.get(sid);
    if (!s?.playerId) return { ok: false, error: 'Join first.' };
    const r = this.currentRound();
    if (!r || r.status !== 'briefing') return { ok: false, error: 'No briefing right now.' };
    if (!r.participants.includes(s.playerId)) return { ok: false, error: 'You are not in this round.' };
    r.ready ??= [];
    if (!r.ready.includes(s.playerId)) {
      r.ready.push(s.playerId);
      this.touch();
    }
    return { ok: true };
  }

  /** Advance the live round's clock. Returns true if something changed (a phase ended). */
  tick(): boolean {
    const r = this.liveRound();
    if (!r || r.status !== 'running') return false;
    const mod = GAMES[r.gameId];
    const before = this.rev;
    // the game sees time slightly behind the real clock: see LATENCY_GRACE_MS
    if (mod.tick(r.state, this.now() - LATENCY_GRACE_MS)) this.touch();
    this.checkFinished(r);
    return this.rev !== before;
  }

  private checkFinished(r: RoundRec): void {
    const mod = GAMES[r.gameId];
    if ((r.status === 'running' || r.status === 'paused') && mod.isFinished(r.state)) {
      r.status = 'finished';
      r.endedAt = this.now();
      r.results = mod.results(r.state);
      this.touch();
    }
  }

  // ------------------------------------------------------------ host commands

  hostCommand(sid: string, cmd: string, args: any): Ack<unknown> {
    const s = this.sessions.get(sid);
    if (s?.role !== 'host') return { ok: false, error: 'Host only.' };
    try {
      const res = this.runHostCommand(cmd, args ?? {});
      if (res.ok) this.touch();
      return res;
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }

  private runHostCommand(cmd: string, a: any): Ack<unknown> {
    const now = this.now();
    switch (cmd) {
      case 'player.sitOut': {
        const p = this.player(a.playerId);
        if (!p) return { ok: false, error: 'No such player.' };
        p.sittingOut = !!a.value;
        return { ok: true };
      }
      case 'player.resetPin': {
        const p = this.player(a.playerId);
        if (!p) return { ok: false, error: 'No such player.' };
        const pin = String(a.pin ?? '');
        if (!/^\d{4}$/.test(pin)) return { ok: false, error: 'PIN must be 4 digits.' };
        p.pinSalt = randomBytes(8).toString('hex');
        p.pinHash = hash(p.pinSalt + pin);
        return { ok: true };
      }
      case 'player.rename': {
        const p = this.player(a.playerId);
        if (!p) return { ok: false, error: 'No such player.' };
        const name = cleanName(a.name);
        if (name.length < 2) return { ok: false, error: 'Name too short.' };
        if (this.activePlayers().some((x) => x.id !== p.id && x.name.toLowerCase() === name.toLowerCase())) {
          return { ok: false, error: 'Name already taken.' };
        }
        p.name = name;
        return { ok: true };
      }
      case 'player.remove': {
        const p = this.player(a.playerId);
        if (!p) return { ok: false, error: 'No such player.' };
        if (this.liveRound()?.participants.includes(p.id)) return { ok: false, error: 'Player is in the live round; end it first or sit them out next round.' };
        p.removed = true;
        for (const sess of this.sessions.values()) if (sess.playerId === p.id) sess.playerId = null;
        if (this.data.draft) this.data.draft.lineup.groups = this.data.draft.lineup.groups.map((g) => g.filter((x) => x !== p.id));
        return { ok: true };
      }

      case 'draft.new': {
        const mod = GAMES[a.gameId];
        if (!mod) return { ok: false, error: 'That game is not built yet.' };
        const preset = mod.meta.presets.find((p) => p.id === a.presetId) ?? mod.meta.presets[0];
        const settings = mod.normalizeSettings(preset.settings) as Record<string, unknown>;
        this.data.draft = {
          gameId: mod.meta.id,
          presetId: preset.id,
          label: preset.name,
          practice: preset.practice,
          settings,
          lineup: this.makeLineup(mod, settings),
        };
        return { ok: true };
      }
      case 'draft.update': {
        const d = this.data.draft;
        if (!d) return { ok: false, error: 'No draft round.' };
        const mod = GAMES[d.gameId];
        if (a.presetId && a.presetId !== d.presetId) {
          const preset = mod.meta.presets.find((p) => p.id === a.presetId);
          if (!preset) return { ok: false, error: 'No such preset.' };
          d.presetId = preset.id;
          d.label = preset.name;
          d.practice = preset.practice;
          d.settings = mod.normalizeSettings(preset.settings) as Record<string, unknown>;
          d.lineup = this.makeLineup(mod, d.settings);
        }
        if (a.settings && typeof a.settings === 'object') {
          const before = JSON.stringify(this.lineupKey(mod, d.settings));
          d.settings = mod.normalizeSettings({ ...d.settings, ...a.settings }) as Record<string, unknown>;
          if (JSON.stringify(this.lineupKey(mod, d.settings)) !== before) d.lineup = this.makeLineup(mod, d.settings);
        }
        if (typeof a.label === 'string') d.label = a.label.slice(0, 60);
        if (typeof a.practice === 'boolean') d.practice = a.practice;
        return { ok: true };
      }
      case 'draft.reshuffle': {
        const d = this.data.draft;
        if (!d) return { ok: false, error: 'No draft round.' };
        d.lineup = this.makeLineup(GAMES[d.gameId], d.settings);
        return { ok: true };
      }
      case 'draft.move': {
        const d = this.data.draft;
        if (!d) return { ok: false, error: 'No draft round.' };
        const pid = String(a.playerId);
        if (!this.player(pid)) return { ok: false, error: 'No such player.' };
        const to = Number(a.group);
        d.lineup.groups = d.lineup.groups.map((g) => g.filter((x) => x !== pid));
        if (to >= 0) {
          while (d.lineup.groups.length <= to) {
            d.lineup.groups.push([]);
          }
          d.lineup.groups[to].push(pid);
        }
        this.tidyLineup(d.lineup);
        return { ok: true };
      }
      case 'draft.addMissing': {
        const d = this.data.draft;
        if (!d) return { ok: false, error: 'No draft round.' };
        const inLineup = new Set(d.lineup.groups.flat());
        for (const p of this.eligiblePlayers()) {
          if (inLineup.has(p.id)) continue;
          if (d.lineup.groups.length === 0) d.lineup.groups.push([]);
          const smallest = d.lineup.groups.reduce((best, g, i) => (g.length < d.lineup.groups[best].length ? i : best), 0);
          d.lineup.groups[smallest].push(p.id);
        }
        this.tidyLineup(d.lineup);
        return { ok: true };
      }
      case 'draft.cancel':
        this.data.draft = null;
        return { ok: true };

      case 'round.start': {
        const d = this.data.draft;
        if (!d) return { ok: false, error: 'Set up a round first.' };
        if (this.liveRound()) return { ok: false, error: 'A round is already running.' };
        const mod = GAMES[d.gameId];
        this.tidyLineup(d.lineup);
        const participants = d.lineup.groups.flat();
        if (participants.length === 0) return { ok: false, error: 'No players in the lineup.' };
        const settings = mod.normalizeSettings(d.settings);
        const seed = newSeed();
        const names = Object.fromEntries(participants.map((pid) => [pid, this.player(pid)?.name ?? '?']));
        const round: RoundRec = {
          id: id('r_'),
          gameId: d.gameId,
          presetId: d.presetId,
          label: d.label || mod.meta.name,
          practice: d.practice,
          settings: settings as Record<string, unknown>,
          lineup: { groups: d.lineup.groups.map((g) => g.slice()), labels: d.lineup.labels.slice() },
          participants,
          status: 'briefing',
          startedAt: now,
          endedAt: null,
          seed,
          state: mod.create({ settings, lineup: d.lineup, names, seed, now }),
          results: null,
          ready: [],
        };
        // hold the game's clock until the host begins play (players read the rules first);
        // { begin: true } skips the briefing (used by tests and quick reruns)
        if (a.begin === true) round.status = 'running';
        else mod.pause(round.state, now);
        this.data.rounds.push(round);
        this.data.currentRoundId = round.id;
        this.data.draft = null;
        this.data.screenMode = 'auto';
        recordPairs(this.data.pairCounts, round.lineup.groups);
        this.notice = null;
        return { ok: true, data: { roundId: round.id } };
      }
      case 'round.begin': {
        const r = this.liveRound();
        if (!r || r.status !== 'briefing') return { ok: false, error: 'No round waiting to begin.' };
        GAMES[r.gameId].resume(r.state, now);
        r.status = 'running';
        r.startedAt = now;
        return { ok: true };
      }
      case 'round.pause': {
        const r = this.liveRound();
        if (!r || r.status !== 'running') return { ok: false, error: 'No running round.' };
        GAMES[r.gameId].pause(r.state, now);
        r.status = 'paused';
        return { ok: true };
      }
      case 'round.resume': {
        const r = this.liveRound();
        if (!r || r.status !== 'paused') return { ok: false, error: 'No paused round.' };
        GAMES[r.gameId].resume(r.state, now);
        r.status = 'running';
        this.notice = null;
        return { ok: true };
      }
      case 'round.finish': {
        const r = this.liveRound();
        if (!r) return { ok: false, error: 'No live round.' };
        if (r.status === 'briefing') {
          // nothing was played: cancel rather than record a round of zeros
          GAMES[r.gameId].finishNow(r.state, now);
          r.status = 'aborted';
          r.endedAt = now;
          r.results = null;
          return { ok: true };
        }
        GAMES[r.gameId].finishNow(r.state, now);
        this.checkFinished(r);
        return { ok: true };
      }
      case 'round.abort': {
        const r = this.liveRound();
        if (!r) return { ok: false, error: 'No live round.' };
        GAMES[r.gameId].finishNow(r.state, now);
        r.status = 'aborted';
        r.endedAt = now;
        r.results = null;
        return { ok: true };
      }
      case 'round.game': {
        const r = this.liveRound();
        if (!r) return { ok: false, error: 'No live round.' };
        if (r.status === 'briefing') return { ok: false, error: 'Press Begin play first.' };
        const res = GAMES[r.gameId].hostCommand(r.state, String(a.cmd), a.args, now);
        if (res.ok) this.checkFinished(r);
        return res;
      }
      case 'round.setPractice': {
        const r = this.data.rounds.find((x) => x.id === a.roundId);
        if (!r) return { ok: false, error: 'No such round.' };
        r.practice = !!a.practice;
        return { ok: true };
      }
      case 'round.delete': {
        const r = this.data.rounds.find((x) => x.id === a.roundId);
        if (!r) return { ok: false, error: 'No such round.' };
        if (r.status === 'briefing' || r.status === 'running' || r.status === 'paused') return { ok: false, error: 'Abort the round first.' };
        this.data.rounds = this.data.rounds.filter((x) => x.id !== r.id);
        if (this.data.currentRoundId === r.id) this.data.currentRoundId = null;
        return { ok: true };
      }
      case 'screen.mode': {
        if (!['auto', 'lobby'].includes(a.mode)) return { ok: false, error: 'Bad mode.' };
        this.data.screenMode = a.mode;
        return { ok: true };
      }
      case 'weights.set': {
        const w = Number(a.weight);
        if (!Number.isFinite(w) || w < 0 || w > 10) return { ok: false, error: 'Weight must be 0-10.' };
        this.data.weights[String(a.gameId)] = w;
        return { ok: true };
      }
      case 'state.export':
        return { ok: true, data: this.snapshot() };
      case 'state.import': {
        this.restore(a.snapshot as HubSnapshot, typeof a.reason === 'string' ? a.reason.slice(0, 200) : 'Restored from a backup.');
        return { ok: true };
      }
      case 'event.reset': {
        if (a.confirm !== 'RESET') return { ok: false, error: 'Type RESET to confirm.' };
        this.data = emptySnapshot(now);
        this.emptyReason = 'reset';
        for (const sess of this.sessions.values()) sess.playerId = null;
        this.notice = 'Started a fresh event. All players need to join again.';
        return { ok: true };
      }
      case 'chat.settings': {
        const st = this.chatSettings();
        if (typeof a.enabled === 'boolean') st.enabled = a.enabled;
        if (typeof a.dms === 'boolean') st.dms = a.dms;
        return { ok: true };
      }
      case 'chat.announce': {
        const text = String(a.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
        if (!text) return { ok: false, error: 'Empty announcement.' };
        const store = this.chatStore();
        store.room.push({ id: store.nextId++, from: 'host', fromName: 'Host', to: 'room', text, at: now, announce: true });
        if (store.room.length > MAX_ROOM) store.room.splice(0, store.room.length - MAX_ROOM);
        return { ok: true };
      }
      case 'notice.dismiss':
        this.notice = null;
        return { ok: true };
      default:
        return { ok: false, error: `Unknown command: ${cmd}` };
    }
  }

  private eligiblePlayers(): PlayerRec[] {
    return this.activePlayers().filter((p) => !p.sittingOut);
  }

  /** Settings that change how the lineup is built; when they change, regroup. */
  private lineupKey(mod: GameModule, settings: Record<string, unknown>): unknown {
    return (mod.lineupKeys ?? ['groupSize']).map((k) => settings[k]);
  }

  private makeLineup(mod: GameModule, settings: Record<string, unknown>): Lineup {
    const ids = this.eligiblePlayers().map((p) => p.id);
    return mod.makeLineup(ids, settings, this.data.pairCounts, makeRng(newSeed()));
  }

  private tidyLineup(l: Lineup): void {
    l.groups = l.groups.filter((g) => g.length > 0);
    const letters = l.groups.map((_, i) => String.fromCharCode(65 + (i % 26)) + (i >= 26 ? String(Math.floor(i / 26)) : ''));
    l.labels = letters;
  }

  // ------------------------------------------------------------ views

  standings(): StandingsView {
    const games = allGameMeta().map((g) => ({ id: g.id, name: g.name }));
    return computeStandings(this.data.rounds, this.activePlayers().map((p) => ({ id: p.id, name: p.name })), games, this.data.weights);
  }

  private summary(r: RoundRec): RoundSummary {
    return {
      id: r.id,
      gameId: r.gameId,
      gameName: GAMES[r.gameId]?.meta.name ?? r.gameId,
      label: r.label,
      practice: r.practice,
      status: r.status,
      startedAt: r.startedAt,
      endedAt: r.endedAt,
      participants: r.participants,
    };
  }

  private hostRound(r: RoundRec): HostRoundInfo {
    return { ...this.summary(r), presetId: r.presetId, ready: r.ready ?? [], results: r.results, lineup: r.lineup };
  }

  /** This player's own result in each finished round they played: rank within the round, never overall. */
  myRounds(pid: PlayerId): MyRoundResult[] {
    const out: MyRoundResult[] = [];
    for (const r of this.data.rounds) {
      if (r.status !== 'finished' || !r.results || !r.results[pid]) continue;
      const scores = Object.values(r.results).map((x) => x.score);
      const mine = r.results[pid].score;
      out.push({
        roundId: r.id,
        gameName: GAMES[r.gameId]?.meta.name ?? r.gameId,
        label: r.label,
        practice: r.practice,
        pnl: r.results[pid].pnl,
        rank: 1 + scores.filter((x) => x > mine + 1e-9).length,
        of: scores.length,
      });
    }
    return out;
  }

  /** `standings` is only used for the host's view; players and the projector never receive it. */
  viewFor(sid: string, standings?: StandingsView): ViewPayload | null {
    const s = this.sessions.get(sid);
    if (!s?.role) return null;
    const now = this.now();
    const r = this.currentRound();
    const mod = r ? GAMES[r.gameId] : undefined;

    if (s.role === 'player') {
      const p = s.playerId ? this.player(s.playerId) : undefined;
      const inRound = !!(p && r && r.participants.includes(p.id));
      const payload: PlayerPayload = {
        kind: 'player',
        serverNow: now,
        me: p ? { id: p.id, name: p.name, sittingOut: p.sittingOut } : null,
        round: r ? this.summary(r) : null,
        inRound,
        game: inRound && r && mod && r.status !== 'aborted' ? mod.playerView(r.state, p!.id, now) : null,
        ready: !!(p && r && r.status === 'briefing' && (r.ready ?? []).includes(p.id)),
        myRounds: p ? this.myRounds(p.id) : [],
        chat: p ? this.playerChat(p.id) : null,
      };
      return payload;
    }
    if (s.role === 'screen') {
      const payload: ScreenPayload = {
        kind: 'screen',
        serverNow: now,
        mode: this.data.screenMode,
        round: r ? this.summary(r) : null,
        game: r && mod && r.status !== 'aborted' ? mod.screenView(r.state, now) : null,
        players: this.activePlayers().map((p) => ({ name: p.name, connected: this.isConnected(p.id) })),
      };
      return payload;
    }
    const payload: HostPayload = {
      kind: 'host',
      serverNow: now,
      eventId: this.data.eventId,
      isEmpty: this.isEmpty(),
      emptyReason: this.isEmpty() ? this.emptyReason : null,
      players: this.activePlayers().map((p) => ({
        id: p.id,
        name: p.name,
        connected: this.isConnected(p.id),
        sittingOut: p.sittingOut,
        joinedAt: p.joinedAt,
        bot: (this.data.bots ?? []).includes(p.id),
      })),
      games: allGameMeta(),
      draft: this.data.draft,
      current: r ? this.hostRound(r) : null,
      rounds: this.data.rounds.map((x) => this.hostRound(x)),
      game: r && mod ? mod.hostView(r.state, now) : null,
      standings: standings ?? this.standings(),
      screenMode: this.data.screenMode,
      notice: this.notice,
      chat: this.hostChat(),
    };
    return payload;
  }
}
