import type { hostView, playerView, screenView } from '../../../../server/games/throw/engine';
import { cx } from '../../util';

export type ThrowPlayerView = NonNullable<ReturnType<typeof playerView>>;
export type ThrowScreenView = ReturnType<typeof screenView>;
export type ThrowHostView = ReturnType<typeof hostView>;
export type ThrowRules = ThrowPlayerView['rules'];

const PIPS: Record<number, number[]> = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };

/** One die. `value` null draws a face-down die ("?"). `secret` tints the owner's own secret dice. */
export function Die({ value, size = 'md', secret = false, bust = false, dim = false }: { value: number | null; size?: 'sm' | 'md' | 'lg'; secret?: boolean; bust?: boolean; dim?: boolean }) {
  if (value === null) {
    return (
      <span className={cx('die', 'hidden', size)} aria-label="secret die">
        ?
      </span>
    );
  }
  const on = PIPS[value] ?? [];
  return (
    <span className={cx('die', size, secret && 'secret', bust && 'bust', dim && 'dim')} data-die={value} aria-label={`die showing ${value}`} title={bust ? `${value}: matched a secret die, so this seat is bust` : String(value)}>
      {Array.from({ length: 9 }, (_, i) => (
        <span key={i} className={cx('pip', on.includes(i) && 'on')} />
      ))}
    </span>
  );
}

/**
 * A seat's dice: the two secret dice (face up only if you may see them), then the face-up starting
 * die, then every die rolled since. Rolled dice that matched a secret die are marked (only visible
 * when the secret dice are).
 */
export function SeatDice({ hidden, secretCount = 2, up, drawn, size = 'md' }: { hidden: number[] | null; secretCount?: number; up: number; drawn: number[]; size?: 'sm' | 'md' | 'lg' }) {
  return (
    <span className="throw-dice">
      <span className="throw-secret" title={hidden ? 'Secret dice: only this seat’s owner sees them' : 'Secret dice: only the owner knows them'}>
        {hidden ? hidden.map((d, i) => <Die key={`s${i}`} value={d} size={size} secret />) : Array.from({ length: secretCount }, (_, i) => <Die key={`s${i}`} value={null} size={size} />)}
      </span>
      <Die value={up} size={size} />
      {drawn.map((d, i) => (
        <Die key={`d${i}`} value={d} size={size} bust={!!hidden && hidden.includes(d)} />
      ))}
    </span>
  );
}

/** "a 2 or a 5" / "a 4": the rolled numbers that would bust a seat with these secret dice. */
export function bustFaces(hidden: number[]): string {
  const u = [...new Set(hidden)].sort((a, b) => a - b);
  return u.length === 1 ? `a ${u[0]}` : `a ${u[0]} or a ${u[1]}`;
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
        Each seat has <b>two secret dice</b> (only its owner sees them) and one face-up die. Its total is all its dice added up. <b>Highest total wins</b>; ties split.
      </li>
      <li>
        In each of {rules.maxDraws} roll rounds, owners choose <b>Roll</b> (one more die, face up) or <b>Stop</b> (done for this hand). No choice = roll while under {rules.houseRollBelow}.
      </li>
      <li>
        <b>Bust:</b> a rolled die that matches either of your secret dice busts your seat, and a bust seat can&apos;t win (unless every seat busts; then the highest total wins).{' '}
        {rules.announceBusts ? 'Busts are announced.' : <b>Only the owner knows.</b>}
        {rules.announceBusts ? '' : ' A bust seat looks like any other and can even keep rolling.'}
      </li>
      <li>
        Everyone trades <b>&ldquo;Seat k wins&rdquo;</b> contracts that pay <b>$100</b> if that seat wins. Prices are 1–99. The prices of all seats should add up to about 100.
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
          If your seat wins you get a <b>${rules.ownerBonus}</b> owner bonus. (So sinking your own seat only pays if you&apos;re short more than {Math.floor(rules.ownerBonus / 100)} of it.)
        </li>
      )}
      {rules.form4 === 'phase' && <li>Form 4: after every trading window, every owner&apos;s position in their own seat is published.</li>}
      {rules.houseMM && <li>The house market maker quotes every seat from the face-up dice only. It doesn&apos;t know anyone&apos;s secret dice.</li>}
      <li>
        At the end of each hand all dice are revealed, along with each owner&apos;s position in their own seat.{' '}
        {rules.dealMode === 'duplicate' ? (
          <>Every table gets the same dice; your score is your P&amp;L compared with the players who held the same seat at the other tables.</>
        ) : (
          <>Each table rolls its own dice. Your score is your P&amp;L.</>
        )}
      </li>
    </ul>
  );
}
