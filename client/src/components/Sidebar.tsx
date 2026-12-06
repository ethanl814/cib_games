import { useEffect, useMemo, useRef, useState } from 'react';
import type { Ack, ChatMessage, PlayerPayload } from '../../../shared/types';
import { GAME_UI } from '../games/registry';
import { cx } from '../util';

export type SidebarTab = 'rules' | 'chat';
type Emit = (event: string, payload?: unknown) => Promise<Ack>;

const SEEN_KEY = 'cib_chat_seen';

/** Last message id seen per channel ('room' or a player id), kept across reloads. */
function useSeen() {
  const [seen, setSeen] = useState<Record<string, number>>(() => {
    try {
      return JSON.parse(localStorage.getItem(SEEN_KEY) ?? '{}');
    } catch {
      return {};
    }
  });
  const mark = (channel: string, id: number) => {
    setSeen((prev) => {
      if ((prev[channel] ?? 0) >= id) return prev;
      const next = { ...prev, [channel]: id };
      localStorage.setItem(SEEN_KEY, JSON.stringify(next));
      return next;
    });
  };
  return { seen, mark };
}

/** Unread messages from other people, per channel. */
export function unreadCounts(v: PlayerPayload, seen: Record<string, number>): Record<string, number> {
  const me = v.me?.id;
  const out: Record<string, number> = {};
  if (!v.chat) return out;
  const count = (channel: string, msgs: ChatMessage[]) => {
    const n = msgs.filter((m) => m.id > (seen[channel] ?? 0) && m.from !== me).length;
    if (n) out[channel] = n;
  };
  count('room', v.chat.room);
  for (const t of v.chat.threads) count(t.withId, t.messages);
  return out;
}

export function useSidebar(v: PlayerPayload | null) {
  const [tab, setTab] = useState<SidebarTab | null>(null);
  const { seen, mark } = useSeen();
  const unread = useMemo(() => (v ? unreadCounts(v, seen) : {}), [v, seen]);
  const totalUnread = Object.values(unread).reduce((a, b) => a + b, 0);
  return { tab, setTab, seen, mark, unread, totalUnread };
}

export function Sidebar({
  v,
  emit,
  tab,
  setTab,
  unread,
  mark,
}: {
  v: PlayerPayload;
  emit: Emit;
  tab: SidebarTab;
  setTab: (t: SidebarTab | null) => void;
  unread: Record<string, number>;
  mark: (channel: string, id: number) => void;
}) {
  return (
    <aside className="sidebar" aria-label={tab === 'rules' ? 'Rules' : 'Chat'}>
      <div className="sidebar-head">
        <div className="seg">
          <button className={cx(tab === 'rules' && 'on')} onClick={() => setTab('rules')}>
            Rules
          </button>
          <button className={cx(tab === 'chat' && 'on')} onClick={() => setTab('chat')}>
            Chat{Object.keys(unread).length > 0 && <span className="count">{Object.values(unread).reduce((a, b) => a + b, 0)}</span>}
          </button>
        </div>
        <button className="ghost" onClick={() => setTab(null)} aria-label="Close">
          Close
        </button>
      </div>
      <div className="sidebar-body">{tab === 'rules' ? <RulesPane v={v} /> : <ChatPane v={v} emit={emit} unread={unread} mark={mark} />}</div>
    </aside>
  );
}

function RulesPane({ v }: { v: PlayerPayload }) {
  const ui = v.round ? GAME_UI[v.round.gameId] : undefined;
  const g = v.inRound ? (v.game as any) : null;
  return (
    <div className="stack">
      {ui && g && v.round ? (
        <section>
          <h2>{v.round.gameName}</h2>
          <p className="lede">{ui.summary}</p>
          {v.round.practice && <p className="note">This is a practice round: play it for real, nothing counts.</p>}
          <ui.Rules g={g} />
        </section>
      ) : (
        <section>
          <h2>Waiting for the next round</h2>
          <p className="lede">The rules for each game appear here as soon as it starts.</p>
        </section>
      )}
      <section>
        <h3>Tonight</h3>
        <ul className="plain">
          <li>Your login is your name and PIN. Use them on any device to get back in, mid-round included.</li>
          <li>Each game starts with a practice round. It plays like the real thing; it just doesn&apos;t count.</li>
          <li>After each round you see your own rank and P&amp;L for it. The overall ranking stays with the host until the end.</li>
          <li>Talk freely: out loud, in the room chat, or privately. The host can read every chat.</li>
        </ul>
      </section>
    </div>
  );
}

function fmtTime(at: number) {
  return new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function ChatPane({ v, emit, unread, mark }: { v: PlayerPayload; emit: Emit; unread: Record<string, number>; mark: (c: string, id: number) => void }) {
  const chat = v.chat;
  const [channel, setChannel] = useState<string>('room');
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const threads = chat?.threads ?? [];
  const thread = channel === 'room' ? null : threads.find((t) => t.withId === channel);
  const person = channel === 'room' ? null : chat?.people.find((p) => p.id === channel);
  const messages = !chat ? [] : channel === 'room' ? chat.room : thread?.messages ?? [];
  const lastId = messages.at(-1)?.id ?? 0;

  // reading a channel marks it seen
  useEffect(() => {
    if (lastId) mark(channel, lastId);
    box.current?.scrollTo({ top: box.current.scrollHeight });
  }, [channel, lastId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!chat) return <p className="muted">Join to chat.</p>;
  const otherPeople = chat.people.filter((p) => !threads.some((t) => t.withId === p.id));
  const disabled = !chat.settings.enabled || (channel !== 'room' && !chat.settings.dms);

  return (
    <div className="chat-pane">
      <div className="channels">
        <button className={cx('channel', channel === 'room' && 'on')} onClick={() => setChannel('room')}>
          Everyone {unread.room ? <span className="count">{unread.room}</span> : null}
        </button>
        {threads.map((t) => (
          <button key={t.withId} className={cx('channel', channel === t.withId && 'on')} onClick={() => setChannel(t.withId)}>
            {t.withName} {unread[t.withId] ? <span className="count">{unread[t.withId]}</span> : null}
          </button>
        ))}
        {chat.settings.dms && otherPeople.length > 0 && (
          <select
            className="new-dm"
            value=""
            onChange={(e) => {
              if (e.target.value) setChannel(e.target.value);
            }}
            aria-label="Message someone privately"
          >
            <option value="">Private message…</option>
            {otherPeople.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.online ? '' : ' (offline)'}
              </option>
            ))}
          </select>
        )}
      </div>
      <div className="channel-title">
        {channel === 'room' ? 'Everyone in the room' : `Private with ${thread?.withName ?? person?.name ?? 'player'}`}
        <span className="muted"> · the host can read this</span>
      </div>
      <div className="messages" ref={box}>
        {messages.length === 0 && <p className="muted small">{channel === 'room' ? 'No messages yet.' : 'Only the two of you (and the host) see this conversation.'}</p>}
        {messages.map((m) => (
          <div key={m.id} className={cx('message', m.from === v.me?.id && 'mine', m.announce && 'announce')}>
            <div className="meta">
              <b>{m.announce ? 'Host' : m.from === v.me?.id ? 'You' : m.fromName}</b> <span>{fmtTime(m.at)}</span>
            </div>
            <div>{m.text}</div>
          </div>
        ))}
      </div>
      {error && <div className="error small">{error}</div>}
      <form
        className="compose"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!text.trim()) return;
          const res = await emit('chat', { to: channel, text });
          if (res.ok) {
            setText('');
            setError(null);
          } else setError(res.error ?? 'Not sent.');
        }}
      >
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={300}
          disabled={disabled}
          placeholder={!chat.settings.enabled ? 'Chat is off' : channel !== 'room' && !chat.settings.dms ? 'Private messages are off' : channel === 'room' ? 'Message everyone' : 'Private message'}
        />
        <button disabled={disabled || !text.trim()}>Send</button>
      </form>
    </div>
  );
}
