import type { HostPayload } from '../../../shared/types';
import { RUN_OF_SHOW } from '../runOfShow';
import { cx } from '../util';

type Cmd = (c: string, args?: unknown) => Promise<{ ok: boolean }>;

/** The night as a checklist: done / live / next, with one-click set-up for any step. */
export function RunOfShow({ v, cmd }: { v: HostPayload; cmd: Cmd }) {
  const live = v.current && (v.current.status === 'briefing' || v.current.status === 'running' || v.current.status === 'paused') ? v.current : null;
  const steps = RUN_OF_SHOW.map((step) => {
    const game = v.games.find((g) => g.id === step.gameId);
    const available = !!game?.available && !!game.presets.find((p) => p.id === step.presetId);
    const done = v.rounds.some((r) => r.gameId === step.gameId && r.presetId === step.presetId && r.status === 'finished');
    const isLive = !!live && live.gameId === step.gameId && live.presetId === step.presetId;
    const drafted = !!v.draft && v.draft.gameId === step.gameId && v.draft.presetId === step.presetId;
    return { ...step, available, done, isLive, drafted };
  });
  const nextIdx = steps.findIndex((s) => !s.done && s.available);
  const doneCount = steps.filter((s) => s.done).length;
  const minutesLeft = steps.filter((s) => !s.done).reduce((a, s) => a + s.minutes, 0);

  const liveStep = steps.find((s) => s.isLive);
  // Re-mount when a round starts or ends: open between rounds, folded to one line during a round
  // so the live controls sit near the top.
  return (
    <details className="panel ros" key={live ? 'live' : 'idle'} open={!live}>
      <summary>
        <b>Tonight&apos;s plan</b>{' '}
        <span className="muted small">
          {doneCount}/{steps.length} done · about {minutesLeft} min to go
          {live && ` · live: ${liveStep ? liveStep.title : `${live.gameName}: ${live.label}`}`}
        </span>
      </summary>
      <ol className="ros-list">
        {steps.map((s, i) => (
          <li key={`${s.gameId}:${s.presetId}`} className={cx('ros-step', s.done && 'done', i === nextIdx && !s.isLive && 'next', s.isLive && 'live', !s.available && 'na')}>
            <span className="ros-mark">{s.done ? '✓' : s.isLive ? '●' : i === nextIdx ? '→' : ''}</span>
            <div className="ros-body">
              <div>
                <b>{s.title}</b> <span className="muted small">~{s.minutes} min</span>
                {s.isLive && <span className="pill live">live</span>}
                {s.drafted && !s.isLive && <span className="pill">set up below</span>}
                {!s.available && <span className="pill">not available</span>}
              </div>
              {(i === nextIdx || s.isLive || s.drafted) && <div className="muted small">{s.note}</div>}
            </div>
            {s.available && !s.isLive && !s.drafted && (
              <button className={cx('small', i === nextIdx && 'primary')} disabled={!!live} title={live ? 'Finish the live round first' : undefined} onClick={() => cmd('draft.new', { gameId: s.gameId, presetId: s.presetId })}>
                {s.done ? 'Again' : 'Set up'}
              </button>
            )}
          </li>
        ))}
      </ol>
    </details>
  );
}
