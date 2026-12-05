import type { hostView, playerView, screenView } from '../../../../server/games/throw/engine';
import { cx } from '../../util';

export type ThrowPlayerView = NonNullable<ReturnType<typeof playerView>>;
export type ThrowScreenView = ReturnType<typeof screenView>;
export type ThrowHostView = ReturnType<typeof hostView>;
export type ThrowRules = ThrowPlayerView['rules'];

const SUIT: Record<string, string> = { S: '♠', H: '♥', D: '♦', C: '♣' };

/** A playing card from its code ("10H", "AS"); `back` draws a face-down card. */
export function Card({ code, back = false, size = 'md', dim = false }: { code?: string | null; back?: boolean; size?: 'sm' | 'md' | 'lg'; dim?: boolean }) {
  if (back || !code) return <span className={cx('throw-card', 'back', size)} aria-label="hidden card" />;
  const suit = code.slice(-1);
  const rank = code.slice(0, -1);
  return (
    <span className={cx('throw-card', size, (suit === 'H' || suit === 'D') && 'red', dim && 'dim')} data-card={code}>
      {rank}
      <span className="s">{SUIT[suit]}</span>
    </span>
  );
}

/** Up card + drawn cards, with the hidden cards face up only if known. */
export function SeatCards({ hidden, hiddenCount, up, drawn, size = 'md' }: { hidden: string[] | null; hiddenCount: number; up: string; drawn: string[]; size?: 'sm' | 'md' | 'lg' }) {
  return (
    <span className="throw-cards">
      {hidden ? hidden.map((c) => <Card key={c} code={c} size={size} />) : Array.from({ length: hiddenCount }, (_, i) => <Card key={`b${i}`} back size={size} />)}
      <Card code={up} size={size} />
      {drawn.map((c) => (
        <Card key={c} code={c} size={size} />
      ))}
    </span>
  );
}

export function seatName(i: number): string {
  return `Seat ${i + 1}`;
}

export function pct(n: number | null | undefined): string {
  return n === null || n === undefined ? '–' : `${Math.round(n)}`;
}

export function signed(n: number): string {
  return n > 0 ? `+${n}` : String(n);
}

/** "flat" / "long 3" / "SHORT 4": an owner's position in their own seat, in words. */
export function ownText(pos: number | null | undefined): string {
  const p = pos ?? 0;
  return p === 0 ? 'flat' : p > 0 ? `long ${p}` : `SHORT ${-p}`;
}

/** Implied-probability bar (0-100). */
export function ProbBar({ value, win }: { value: number | null; win?: boolean }) {
  const v = value === null ? 0 : Math.max(0, Math.min(100, value));
  return (
    <div className={cx('throw-prob', win && 'win')} title={value === null ? 'no market' : `${Math.round(v)}%`}>
      <div style={{ width: `${v}%` }} />
    </div>
  );
}

/** Plain-English rules for the settings in force this round. */
export function RulesText({ rules }: { rules: ThrowRules }) {
  return (
    <ul className="small" style={{ paddingLeft: 18, margin: 0 }}>
      <li>
        Each seat is a blackjack hand: a face-down card only its owner sees, plus a face-up card. Closest to 21 without going over wins; if everyone busts, the lowest total wins; ties split.
      </li>
      <li>
        Everyone trades <b>&ldquo;Seat k wins&rdquo;</b> contracts that pay <b>$100</b> if that seat wins. Prices are 1–99. The prices of all seats should add up to about 100.
      </li>
      <li>
        You own one seat and <b>you</b> decide when it hits. Each draw round owners choose Hit or Stand (no choice = hit below 17). New cards land face up. Busts are {rules.announceBusts ? 'announced.' : <b>not announced</b>}
        {rules.announceBusts ? '' : ': a busted seat just looks like it stood.'}
      </li>
      <li>
        Limits: ±{rules.maxPosition} contracts per seat (resting orders count), {rules.maxOrderQty} per order.{' '}
        {rules.ownShortLimit === 0 ? (
          <b>You can&apos;t be short your own seat.</b>
        ) : (
          <>
            You may be short your own seat by up to <b>{rules.ownShortLimit}</b>.
          </>
        )}
      </li>
      {rules.ownerBonus > 0 && (
        <li>
          If your seat wins you get a <b>${rules.ownerBonus}</b> owner bonus. (So throwing your seat only pays if you&apos;re short more than {Math.floor(rules.ownerBonus / 100)} of it.)
        </li>
      )}
      {rules.form4 === 'phase' && <li>Form 4: after every trading window, every owner&apos;s position in their own seat is published.</li>}
      {rules.houseMM && <li>The house market maker quotes every seat from the face-up cards only. It doesn&apos;t know what owners know.</li>}
      <li>
        At the end of each hand all cards are revealed, along with each owner&apos;s position in their own seat.{' '}
        {rules.dealMode === 'duplicate' ? (
          <>Every table is dealt the same cards; your score is your P&amp;L compared with the players who held the same seat at the other tables.</>
        ) : (
          <>Each table has its own deck. Your score is your P&amp;L.</>
        )}
      </li>
    </ul>
  );
}
