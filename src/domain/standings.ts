/**
 * The tournament table.
 *
 * @module
 */

import { type GameState, pointsForPlace } from "./game.ts";

/** One line of the table. */
export interface StandingRow {
  readonly playerId: number;
  /** 1 for the leader. Players level on points and wins share a place. */
  readonly place: number;
  /** Imported points plus points from games. */
  readonly points: number;
  readonly startPoints: number;
  readonly games: number;
  readonly wins: number;
  /** Three-dart average over all games, or `null` before the first dart. */
  readonly average: number | null;
}

/**
 * Builds the table.
 *
 * Only finished games count. Rows are sorted by points, then wins, then by
 * `playerIds` order; place numbers ignore that last tie-break.
 *
 * @param input.playerIds Every player to list, even without games or points.
 * @param input.startPoints Imported points by player id; missing means 0.
 */
export function computeStandings(input: {
  playerIds: readonly number[];
  startPoints: ReadonlyMap<number, number>;
  games: readonly GameState[];
}): StandingRow[] {
  const rows = input.playerIds.map((playerId) => {
    const startPoints = input.startPoints.get(playerId) ?? 0;
    let points = startPoints, games = 0, wins = 0, darts = 0, scored = 0;
    for (const game of input.games) {
      if (!game.isFinished) continue;
      const player = game.players.find((p) => p.playerId === playerId);
      if (!player || player.place === null) continue;
      games += 1;
      if (player.place === 1) wins += 1;
      points += pointsForPlace(player.place);
      darts += player.dartsThrown;
      scored += player.pointsScored;
    }
    return { playerId, startPoints, points, games, wins, average: threeDartAverage(scored, darts) };
  });

  rows.sort((a, b) => b.points - a.points || b.wins - a.wins);
  // A row's place is one more than the number of rows ahead of it, so level
  // rows share the place of the first of them.
  return rows.map((row) => ({
    ...row,
    place: rows.findIndex((other) => other.points === row.points && other.wins === row.wins) + 1,
  }));
}

/** Points per three darts, or `null` when no dart was thrown. */
export function threeDartAverage(points: number, darts: number): number | null {
  return darts === 0 ? null : (points / darts) * 3;
}
