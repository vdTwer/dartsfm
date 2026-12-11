/**
 * Every dart of every game as a CSV table, one row per dart.
 *
 * A visit typed as a sum (before every dart was saved) has no known darts; it
 * gets one row with the dart columns empty, so the table still holds every
 * visit.
 *
 * @module
 */

import { dartValue, formatDart, visitDarts } from "./darts.ts";
import type { GameState, ScoredVisit } from "./game.ts";

/** A game as the export needs it. */
export interface ExportGame {
  readonly id: number;
  /** The tournament's name; empty for a friendly game. */
  readonly tournament: string;
  /** A friendly game (Freundschaftsspiel) counts for no tournament. */
  readonly friendly: boolean;
  /** The game's number in its tournament, or among friendly games. */
  readonly number: number;
  /** `YYYY-MM-DD`. */
  readonly day: string;
  readonly state: GameState;
}

export const CSV_HEADER = [
  "tournament",
  "game",
  "day",
  "player",
  "visit",
  "dart",
  "field",
  "segment",
  "multiplier",
  "points",
  "visit_result",
  "visit_points",
  "thrown_at",
  "friendly",
] as const;

/**
 * Builds the CSV text (RFC 4180, comma separated, CRLF line ends).
 *
 * @param thrownAt When a dart was thrown, by game id, visit number and dart
 *   position (both from 1); `null` when unknown.
 */
export function dartsCsv(
  games: readonly ExportGame[],
  names: ReadonlyMap<number, string>,
  thrownAt: (gameId: number, visit: number, position: number) => string | null,
): string {
  const rows: (string | number)[][] = [[...CSV_HEADER]];
  for (const game of games) {
    const visits: { visit: ScoredVisit; result: string }[] = game.state.visits
      .map((visit) => ({ visit, result: visit.outcome.kind }));
    if (game.state.openVisit) visits.push({ visit: game.state.openVisit, result: "open" });

    for (const [index, { visit, result }] of visits.entries()) {
      const start = [game.tournament, game.number, game.day, names.get(visit.playerId) ?? "?", index + 1];
      const end = [result, visit.outcome.points];
      const darts = visitDarts(visit.visit);
      const friendly = game.friendly ? 1 : 0;
      if (darts.length === 0) rows.push([...start, "", "", "", "", "", ...end, "", friendly]);
      for (const [position, d] of darts.map((d, i) => [i + 1, d] as const)) {
        rows.push([
          ...start,
          position,
          formatDart(d),
          d.segment,
          d.multiplier,
          dartValue(d),
          ...end,
          thrownAt(game.id, index + 1, position) ?? "",
          friendly,
        ]);
      }
    }
  }
  return rows.map((row) => row.map(csvField).join(",")).join("\r\n") + "\r\n";
}

/** Quotes a field when it holds a comma, quote or line break. */
function csvField(value: string | number): string {
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}
