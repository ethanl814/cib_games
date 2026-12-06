import { useNow, type ConnStatus } from '../net';
import type { StandingsView } from '../../../shared/types';
import { cx, money, pnlClass, pts } from '../util';

export function ConnectionBanner({ status }: { status: ConnStatus }) {
  if (status === 'online') return null;
  return <div className="conn-banner">{status === 'connecting' ? 'Connecting to server…' : 'Connection lost — reconnecting…'}</div>;
}

export function ConnDot({ status }: { status: ConnStatus }) {
  return (
    <span className="small muted">
      <span className={cx('dot', status === 'online' ? 'on' : 'off')} />
      <span className="conn-text">{status === 'online' ? 'online' : status}</span>
    </span>
  );
}

/** Seconds left until a server-time deadline (or a frozen value while paused). */
export function Countdown({ endsAt, pausedMs, className }: { endsAt: number | null; pausedMs?: number | null; className?: string }) {
  const now = useNow(200);
  let ms: number;
  if (endsAt !== null) ms = Math.max(0, endsAt - now);
  else if (pausedMs !== null && pausedMs !== undefined) ms = pausedMs;
  else return <span className={cx('countdown', className)}>--</span>;
  const s = Math.ceil(ms / 1000);
  const text = s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `0:${String(s).padStart(2, '0')}`;
  return <span className={cx('countdown', s <= 5 && endsAt !== null && 'urgent', className)}>{endsAt === null ? `paused ${text}` : text}</span>;
}

export function StandingsTable({ standings, meId, limit, showPnl = true }: { standings: StandingsView; meId?: string; limit?: number; showPnl?: boolean }) {
  const rows = limit ? standings.rows.slice(0, limit) : standings.rows;
  if (standings.games.length === 0) return <p className="muted">No scored rounds yet.</p>;
  return (
    <div className="scroll">
      <table>
        <thead>
          <tr>
            <th>#</th>
            <th>Player</th>
            {standings.games.map((g) => (
              <th key={g.gameId} className="r">
                {g.name}
                {g.weight !== 1 ? ` ×${g.weight}` : ''}
              </th>
            ))}
            <th className="r">Total pts</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.playerId} className={r.playerId === meId ? 'me' : undefined}>
              <td className="num">{r.rank}</td>
              <td>{r.name}</td>
              {standings.games.map((g) => {
                const c = r.perGame[g.gameId];
                return (
                  <td key={g.gameId} className="r num">
                    {c ? (
                      <>
                        {pts(c.rankPoints)}
                        {showPnl && <span className={cx('small', pnlClass(c.pnl))}> ({money(c.pnl)})</span>}
                      </>
                    ) : (
                      <span className="muted">–</span>
                    )}
                  </td>
                );
              })}
              <td className="r num">
                <b>{pts(r.total)}</b>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function standingsCsv(standings: StandingsView): string {
  const head = ['rank', 'player', ...standings.games.flatMap((g) => [`${g.name} points`, `${g.name} P&L`]), 'total points'];
  const lines = [head.join(',')];
  for (const r of standings.rows) {
    const cells = [String(r.rank), `"${r.name.replace(/"/g, '""')}"`];
    for (const g of standings.games) {
      const c = r.perGame[g.gameId];
      cells.push(c ? c.rankPoints.toFixed(2) : '', c ? String(Math.round(c.pnl)) : '');
    }
    cells.push(r.total.toFixed(2));
    lines.push(cells.join(','));
  }
  return lines.join('\n');
}
