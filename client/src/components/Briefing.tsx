import type { ReactNode } from 'react';
import { cx } from '../util';

/**
 * A round's briefing: what players read before the clock starts. Every game fills the same
 * shape, so players always find the setup, their job, how money is made, the twist, this round's
 * specifics and their own seat/group/role in the same places.
 */
export interface BriefingDoc {
  /** One sentence: the goal. */
  lede: string;
  /** Ordered sections: The setup, Your job, How you make money, What makes it tricky, ... */
  sections: { heading: string; body: ReactNode }[];
  /** Rules that depend on this round's settings. */
  thisRound: ReactNode[];
  /** The reader's own group / table / role (player view only). */
  you?: ReactNode;
  /** How the round is scored. */
  scoring: ReactNode;
}

export interface BriefingContext {
  mode: 'player' | 'screen' | 'host';
  meName?: string;
}

export type BriefingFn = (g: any, ctx: BriefingContext) => BriefingDoc;

export function BriefingBody({ doc, mode }: { doc: BriefingDoc; mode: BriefingContext['mode'] }) {
  return (
    <div className={cx('briefing-body', `briefing-${mode}`)}>
      {doc.you && mode === 'player' && <div className="briefing-you">{doc.you}</div>}
      <div className="briefing-grid">
        {doc.sections.map((s) => (
          <section key={s.heading} className="briefing-section">
            <h3>{s.heading}</h3>
            <div>{s.body}</div>
          </section>
        ))}
        <section className="briefing-section">
          <h3>This round</h3>
          <ul className="plain">
            {doc.thisRound.map((r, i) => (
              <li key={i}>{r}</li>
            ))}
          </ul>
        </section>
        <section className="briefing-section">
          <h3>How you&apos;re scored</h3>
          <div>{doc.scoring}</div>
        </section>
      </div>
    </div>
  );
}

/** Header used by the player page and the projector. */
export function BriefingHeader({ gameName, label, practice, lede, big = false }: { gameName: string; label: string; practice: boolean; lede: string; big?: boolean }) {
  return (
    <div className={cx('briefing-head', big && 'big')}>
      <div className="muted">
        {label}
        {practice && !/practice/i.test(label) ? ' · practice' : ''}
      </div>
      <h1>{gameName}</h1>
      <p className="lede">{lede}</p>
      {practice && <p className="briefing-practice">Practice round: it plays like the real thing, but nothing counts.</p>}
    </div>
  );
}

export function nice(n: number): string {
  return `$${Math.round(n).toLocaleString('en-US')}`;
}

export function pct(x: number): string {
  return `${Math.round(x * 100)}%`;
}

export function list(names: string[]): string {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}
