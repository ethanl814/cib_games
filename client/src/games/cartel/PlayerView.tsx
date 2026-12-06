import { useEffect, useRef, useState } from 'react';
import type { Ack } from '../../../../shared/types';
import { Countdown } from '../../components/common';
import { cx, money, pnlClass, widthColor } from '../../util';
import { type CartelPlayerView, Heatmap, RulesText } from './common';

type Emit = (event: string, payload?: unknown) => Promise<Ack>;

export function CartelPlayer({ g, emit, roundId, label, practice }: { g: CartelPlayerView; emit: Emit; roundId: string; label: string; practice: boolean }) {
  const [pending, setPending] = useState<number | null>(null);
  const [rulesOpen, setRulesOpen] = useState(g.period <= 2 && g.status !== 'finished');
  const [error, setError] = useState<string | null>(null);
  const finished = g.status === 'finished';
  const shown = pending ?? g.myQuote;

  // the server's view wins once it catches up
  useEffect(() => setPending(null), [g.myQuote, g.period]);

  async function act(action: unknown) {
    const res = await emit('action', { roundId, action });
    if (!res.ok) setError(res.error ?? 'Something went wrong.');
    else setError(null);
    return res;
  }

  function quote(w: number) {
    if (finished) return;
    setPending(w);
    void act({ type: 'quote', width: w });
  }

  // number keys set the quote (not while typing in chat)
  const quoteRef = useRef(quote);
  quoteRef.current = quote;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
      const n = Number(e.key);
      if (Number.isInteger(n) && n >= 1 && n <= g.rules.maxWidth) quoteRef.current(n);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [g.rules.maxWidth]);

  async function report() {
    if (!window.confirm('Report your group’s cartel to the regulator?\n\nIf there is enough evidence you are immune and get a reward; everyone else in your group is fined. If not, you pay a penalty.')) return;
    await act({ type: 'report' });
  }

  const last = g.history.at(-1);
  const shares = Math.round(g.rules.tickValue * 10); // $ per tick per fill / $0.10 per tick
  const price = (ticks: number) => `$${(100 + ticks * 0.1).toFixed(2)}`;
  const nameOf = (id: string) => g.group.members.find((m) => m.id === id)?.name ?? 'someone';
  const lastStory = (() => {
    if (!last) return null;
    if (last.fills > 0) {
      const adverse = last.adverseFills ? ` ${last.adverseFills} of them were informed traders, who cost you money.` : '';
      return `Period ${last.period}: you had the best price and traded with ${last.fills} customer${last.fills === 1 ? '' : 's'} (${money(last.pnl, true)}).${adverse}`;
    }
    if (last.rivals) {
      const tight = last.rivals.filter((r) => r.width < last.width).sort((a, b) => a.width - b.width);
      if (tight.length) return `Period ${last.period}: ${nameOf(tight[0].id)} quoted ${tight[0].width} (tighter than your ${last.width}) and took every customer.`;
      return `Period ${last.period}: no customers came to your price this time.`;
    }
    return `Period ${last.period}: no customers traded with you. Either someone quoted tighter, or the market was slow.`;
  })();

  return (
    <div className="stack">
      <div className="panel cartel-head">
        <div>
          <div className="muted small">
            Spread Cartel · {label} {practice && !/practice/i.test(label) && <span className="pill practice">practice</span>}
          </div>
          <div style={{ fontSize: '1.25rem', fontWeight: 700 }}>
            Group {g.group.label}:{' '}
            {g.group.members.map((m, i) => (
              <span key={m.id} className={m.id === g.me ? 'pos' : undefined}>
                {i > 0 && ', '}
                {m.name}
                {m.id === g.me && ' (you)'}
              </span>
            ))}
          </div>
        </div>
        <div style={{ flex: 1 }} />
        <div style={{ textAlign: 'right' }}>
          <div className="muted small">{finished ? 'Round over' : g.status === 'paused' ? 'Paused' : 'Period'}</div>
          <div className="num big" style={{ fontSize: '1.6rem', fontWeight: 700 }}>
            {finished ? g.resolved : g.period}
            {g.totalPeriods ? <span className="muted"> / {g.totalPeriods}</span> : !finished && <span className="muted"> / ?</span>}
          </div>
        </div>
        {!finished && (
          <div style={{ textAlign: 'right', minWidth: 90 }}>
            <div className="muted small">Closes in</div>
            <Countdown endsAt={g.periodEndsAt} pausedMs={g.pausedRemainingMs} className="big" />
          </div>
        )}
      </div>

      {error && <div className="banner bad">{error}</div>}
      {g.newsNow && <div className="news">News is out: informed traders are active this period.</div>}

      {finished && g.reveal && (
        <div className="panel">
          <h2>The reveal: everyone&apos;s quotes in Group {g.group.label}</h2>
          <Heatmap members={g.reveal.members} periods={g.reveal.periods} maxWidth={g.rules.maxWidth} me={g.me} showDemand />
          <p className="muted small">White outline = tightest quote while someone else was wider (took the flow). N = news, A = audit (clean), F = audit that fined the group. Demand: S slow, N normal, B busy.</p>
          <table style={{ maxWidth: 560 }}>
            <thead>
              <tr>
                <th>Player</th>
                <th className="r">Net P&amp;L</th>
                <th className="r">Fines</th>
                <th className="r">Rewards</th>
              </tr>
            </thead>
            <tbody>
              {g.reveal.members
                .slice()
                .sort((a, b) => b.pnl - a.pnl)
                .map((m) => (
                  <tr key={m.id} className={m.id === g.me ? 'me' : undefined}>
                    <td>{m.name}</td>
                    <td className={cx('r num', pnlClass(m.pnl))}>{money(m.pnl)}</td>
                    <td className="r num">{m.fines ? money(-m.fines) : '–'}</td>
                    <td className="r num">{m.rewards ? money(m.rewards) : '–'}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="cartel-layout">
        <div className="stack">
          {!finished && (
            <div className="panel">
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <h2 style={{ margin: 0 }}>Your quote</h2>
                <span className="muted small">keys 1–{Math.min(9, g.rules.maxWidth)} work too</span>
              </div>
              <p className="cartel-frame">
                You make a market in one stock. Fair value is <b>$100.00</b> and never moves. Your width is how far from it you quote, in 10¢ ticks. Customers trade {shares} shares with whoever in your group quotes <b>tightest</b>.
              </p>
              <div className="width-buttons" style={{ marginTop: 10 }}>
                {Array.from({ length: g.rules.maxWidth }, (_, i) => i + 1).map((w) => (
                  <button
                    key={w}
                    className={cx(shown === w && 'sel')}
                    style={{ background: shown === w ? widthColor(w, g.rules.maxWidth) : undefined }}
                    onClick={() => quote(w)}
                  >
                    {w}
                  </button>
                ))}
              </div>
              <p className="cartel-myquote">
                You buy at <b className="num">{price(-shown)}</b> and sell at <b className="num">{price(shown)}</b>: <b>{money(shown * g.rules.tickValue)}</b> per customer you trade with.
              </p>
              {g.rivalQuotes && (
                <div className="cartel-book">
                  <div className="muted small">Practice only: everyone’s quote right now (the tightest gets every customer)</div>
                  <table>
                    <tbody>
                      {[{ id: g.me, name: 'You', width: shown }, ...g.rivalQuotes]
                        .slice()
                        .sort((a, b) => a.width - b.width)
                        .map((r) => {
                          const best = r.width === Math.min(shown, ...g.rivalQuotes!.map((x) => x.width));
                          return (
                            <tr key={r.id} className={cx(r.id === g.me && 'me', best && 'best')}>
                              <td>{r.name}</td>
                              <td className="r num">{r.width} ticks</td>
                              <td className="r num">
                                {price(-r.width)} / {price(r.width)}
                              </td>
                              <td className="small">{best ? 'best price' : ''}</td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {lastStory && !finished && <div className="cartel-story">{lastStory}</div>}

          <div className="stat-grid">
            <div className="stat">
              <div className="label">Net P&amp;L</div>
              <div className={cx('value', pnlClass(g.pnl))}>{money(g.pnl)}</div>
            </div>
            <div className="stat">
              <div className="label">Last period</div>
              <div className={cx('value', pnlClass(last?.pnl))}>{last ? money(last.pnl, true) : '–'}</div>
              <div className="small muted">{last ? `${last.fills} fill${last.fills === 1 ? '' : 's'}${last.adverseFills ? `, ${last.adverseFills} adverse` : ''}` : ''}</div>
            </div>
            {(g.rules.auditProb > 0 || g.rules.leniency) && (
              <div className="stat">
                <div className="label">Fine exposure</div>
                <div className="value warn">{money(g.exposure)}</div>
                <div className="small muted">if convicted now</div>
              </div>
            )}
            {(g.fines > 0 || g.rewards > 0) && (
              <div className="stat">
                <div className="label">Fines / rewards</div>
                <div className="value">
                  <span className="neg">{money(-g.fines)}</span> <span className="pos">{money(g.rewards)}</span>
                </div>
              </div>
            )}
          </div>

          {g.rules.leniency && !finished && (
            <div className="panel row">
              <button className="danger" disabled={!g.canReport} onClick={report}>
                Report the cartel
              </button>
              <span className="muted small">{g.canReport ? 'First valid report wins immunity and a reward.' : g.status === 'paused' ? 'Paused.' : 'You reported recently; wait a few periods.'}</span>
            </div>
          )}

          <div className="panel">
            <h3>Your history</h3>
            <div className="scroll" style={{ maxHeight: 360 }}>
              <table>
                <thead>
                  <tr>
                    <th>Per.</th>
                    <th className="r">Width</th>
                    <th className="r">Fills</th>
                    <th className="r">Adverse</th>
                    <th className="r">P&amp;L</th>
                    <th className="r">Cum. trading</th>
                    {g.rules.showRivalQuotes && <th>Rivals</th>}
                    {g.rules.showGroupVolume && <th className="r">Group vol.</th>}
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {g.history
                    .slice()
                    .reverse()
                    .map((h) => (
                      <tr key={h.period}>
                        <td className="num">{h.period}</td>
                        <td className="r num">{h.width}</td>
                        <td className="r num">{h.fills}</td>
                        <td className={cx('r num', h.adverseFills > 0 && 'neg')}>{h.adverseFills || ''}</td>
                        <td className={cx('r num', pnlClass(h.pnl))}>{money(h.pnl, true)}</td>
                        <td className="r num">{money(h.cumTrading)}</td>
                        {g.rules.showRivalQuotes && <td className="num small">{h.rivals?.map((r) => r.width).join(' · ')}</td>}
                        {g.rules.showGroupVolume && <td className="r num">{h.groupVolume}</td>}
                        <td className="small">
                          {h.news && <span className="mark news-mark">N</span>}
                          {h.audit === 'convicted' ? <span className="mark fine-mark">F</span> : h.audit === 'clean' ? <span className="mark">A</span> : null}
                        </td>
                      </tr>
                    ))}
                  {g.history.length === 0 && (
                    <tr>
                      <td colSpan={9} className="muted">
                        Results appear here after each period.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div className="stack">
          {g.rules.chat && <Chat g={g} send={(text) => act({ type: 'chat', text })} disabled={finished} />}
          {g.events.length > 0 && (
            <div className="panel events">
              <h3>Announcements</h3>
              {g.events
                .slice()
                .reverse()
                .slice(0, 10)
                .map((e) => (
                  <div key={e.id} className={cx('ev', e.kind)}>
                    <span className="muted num">P{e.period}</span> {e.text}
                  </div>
                ))}
            </div>
          )}
          <details className="panel" open={rulesOpen} onToggle={(e) => setRulesOpen((e.target as HTMLDetailsElement).open)}>
            <summary>Rules for this round</summary>
            <div style={{ marginTop: 8 }}>
              <RulesText rules={g.rules} totalPeriods={g.totalPeriods} />
            </div>
          </details>
        </div>
      </div>
    </div>
  );
}

function Chat({ g, send, disabled }: { g: CartelPlayerView; send: (t: string) => Promise<Ack>; disabled: boolean }) {
  const [text, setText] = useState('');
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.scrollTo({ top: box.current.scrollHeight });
  }, [g.chat.length]);
  return (
    <div className="panel chat">
      <h3>Group {g.group.label} chat</h3>
      <div className="msgs" ref={box}>
        {g.chat.length === 0 && <div className="muted small">Only your group sees this. (The host can too.)</div>}
        {g.chat.map((m) => (
          <div key={m.id} className={cx('msg', m.playerId === g.me && 'mine')}>
            <b>{m.name}</b> <span className="muted small num">P{m.period}</span> {m.text}
          </div>
        ))}
      </div>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!text.trim()) return;
          const res = await send(text);
          if (res.ok) setText('');
        }}
      >
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder={disabled ? 'Round over' : 'Message your group'} maxLength={240} disabled={disabled} />
        <button disabled={disabled}>Send</button>
      </form>
    </div>
  );
}
