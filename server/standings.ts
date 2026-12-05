import type { PlayerId, PlayerResult, StandingsRow, StandingsView } from '../shared/types.js';

export interface ScoredRound {
  gameId: string;
  practice: boolean;
  status: string;
  results: Record<PlayerId, PlayerResult> | null;
}

/**
 * Rank points within one game: 100 for first, 0 for last, linear in rank, ties share the
 * average of the ranks they span. A single participant gets 100.
 */
export function rankPoints(scores: Record<PlayerId, number>): Record<PlayerId, { rank: number; points: number }> {
  const ids = Object.keys(scores);
  const n = ids.length;
  const sorted = ids.slice().sort((a, b) => scores[b] - scores[a]);
  const out: Record<PlayerId, { rank: number; points: number }> = {};
  let i = 0;
  while (i < n) {
    let j = i;
    while (j + 1 < n && Math.abs(scores[sorted[j + 1]] - scores[sorted[i]]) < 1e-9) j++;
    const avgRank = (i + 1 + (j + 1)) / 2;
    const points = n === 1 ? 100 : (100 * (n - avgRank)) / (n - 1);
    for (let k = i; k <= j; k++) out[sorted[k]] = { rank: i + 1, points };
    i = j + 1;
  }
  return out;
}

export function computeStandings(
  rounds: ScoredRound[],
  players: { id: PlayerId; name: string }[],
  games: { id: string; name: string }[],
  weights: Record<string, number>,
): StandingsView {
  const gameViews: StandingsView['games'] = [];
  const perGame: Record<string, Record<PlayerId, { score: number; pnl: number; rank: number; points: number }>> = {};

  for (const g of games) {
    const scored = rounds.filter((r) => r.gameId === g.id && !r.practice && r.status === 'finished' && r.results);
    if (scored.length === 0) continue;
    const score: Record<PlayerId, number> = {};
    const pnl: Record<PlayerId, number> = {};
    for (const r of scored) {
      for (const [pid, res] of Object.entries(r.results!)) {
        score[pid] = (score[pid] ?? 0) + res.score;
        pnl[pid] = (pnl[pid] ?? 0) + res.pnl;
      }
    }
    const ranks = rankPoints(score);
    perGame[g.id] = {};
    for (const pid of Object.keys(score)) {
      perGame[g.id][pid] = { score: score[pid], pnl: pnl[pid], rank: ranks[pid].rank, points: ranks[pid].points };
    }
    gameViews.push({ gameId: g.id, name: g.name, scoredRounds: scored.length, weight: weights[g.id] ?? 1 });
  }

  const rows: StandingsRow[] = players.map((p) => {
    const cells: StandingsRow['perGame'] = {};
    let total = 0;
    for (const gv of gameViews) {
      const c = perGame[gv.gameId][p.id];
      if (c) {
        cells[gv.gameId] = { score: c.score, pnl: c.pnl, rank: c.rank, rankPoints: c.points };
        total += c.points * gv.weight;
      } else {
        cells[gv.gameId] = null;
      }
    }
    return { playerId: p.id, name: p.name, perGame: cells, total, rank: 0 };
  });

  rows.sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  for (let i = 0; i < rows.length; i++) {
    rows[i].rank = i > 0 && Math.abs(rows[i].total - rows[i - 1].total) < 1e-9 ? rows[i - 1].rank : i + 1;
  }
  return { games: gameViews, rows };
}
