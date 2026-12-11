/**
 * A player's statistics, computed from finished games.
 *
 * @module
 */

import { canCheckOut, formatDart, visitDarts } from "./darts.ts";
import { type GameRules, type GameState, pointsForPlace } from "./game.ts";
import { threeDartAverage } from "./standings.ts";

/** A finished game as the statistics need it. */
export interface StatsGame {
  /** `YYYY-MM-DD`. */
  readonly day: string;
  readonly rules: GameRules;
  readonly state: GameState;
  /** A friendly game (Freundschaftsspiel) awards no points. */
  readonly friendly: boolean;
}

/** How often a player finished from one range of points left. */
export interface CheckoutRange {
  readonly from: number;
  readonly to: number;
  /** Visits the player started with between `from` and `to` points left. */
  readonly attempts: number;
  /** Of those, the visits that ended the game for the player. */
  readonly checkouts: number;
}

/** Everything the player page shows. Counts are 0 and maxima `null` without data. */
export interface PlayerStats {
  readonly games: number;
  readonly wins: number;
  /** `placeCounts[0]` is first places, `[1]` second places, and so on. */
  readonly placeCounts: readonly number[];
  readonly gamePoints: number;
  readonly average: number | null;
  readonly dartsThrown: number;
  readonly highestVisit: number | null;
  readonly visitsOf100: number;
  readonly visitsOf140: number;
  readonly visitsOf180: number;
  readonly highestCheckout: number | null;
  readonly checkoutRanges: readonly CheckoutRange[];
  /** See {@linkcode reliableCheckoutLimit}. */
  readonly reliableUpTo: number | null;
  /** Darts per field label (`20`, `T20`, `Bull`, `0` …). Only darts entered one by one. */
  readonly fieldHits: ReadonlyMap<string, number>;
  /** Darts entered one by one, the base of `fieldHits`. */
  readonly dartsWithField: number;
  readonly averageByDay: readonly { day: string; average: number }[];
}

/** The ranges of points left that checkout rates are grouped by. */
export const CHECKOUT_RANGES: readonly (readonly [number, number])[] = [
  [1, 20],
  [21, 30],
  [31, 40],
  [41, 50],
  [51, 60],
  [61, 80],
  [81, 100],
  [101, 180],
];

/** Fewest attempts in a range before its rate counts as evidence. */
export const MIN_ATTEMPTS = 3;
/** The share of checkouts that counts as reliable. */
export const RELIABLE_RATE = 0.5;

/**
 * Computes a player's statistics.
 *
 * @param games Finished games; games the player did not play are skipped.
 */
export function computePlayerStats(playerId: number, games: readonly StatsGame[]): PlayerStats {
  const placeCounts = [0, 0, 0, 0];
  const fieldHits = new Map<string, number>();
  const byDay = new Map<string, { points: number; darts: number }>();
  const ranges = CHECKOUT_RANGES.map(([from, to]) => ({ from, to, attempts: 0, checkouts: 0 }));
  let gamesPlayed = 0, gamePoints = 0, darts = 0, scored = 0, dartsWithField = 0;
  let highestVisit: number | null = null, highestCheckout: number | null = null;
  let visitsOf100 = 0, visitsOf140 = 0, visitsOf180 = 0;

  for (const game of games) {
    const player = game.state.players.find((p) => p.playerId === playerId);
    if (!game.state.isFinished || !player || player.place === null) continue;
    gamesPlayed += 1;
    if (!game.friendly) gamePoints += pointsForPlace(player.place);
    if (player.place <= placeCounts.length) placeCounts[player.place - 1] += 1;
    darts += player.dartsThrown;
    scored += player.pointsScored;
    const day = byDay.get(game.day) ?? { points: 0, darts: 0 };
    byDay.set(game.day, { points: day.points + player.pointsScored, darts: day.darts + player.dartsThrown });

    for (const visit of game.state.visits) {
      if (visit.playerId !== playerId) continue;
      const { outcome } = visit;
      if (outcome.kind !== "bust") {
        highestVisit = Math.max(highestVisit ?? 0, outcome.points);
        if (outcome.points >= 100) visitsOf100 += 1;
        if (outcome.points >= 140) visitsOf140 += 1;
        if (outcome.points === 180) visitsOf180 += 1;
      }
      if (outcome.kind === "checkout") highestCheckout = Math.max(highestCheckout ?? 0, outcome.points);

      // Only a rest that three darts can finish is a chance to check out.
      const range = ranges.find((r) => visit.remainingBefore >= r.from && visit.remainingBefore <= r.to);
      if (range && canCheckOut({ remaining: visit.remainingBefore, doubleOut: game.rules.doubleOut })) {
        range.attempts += 1;
        if (outcome.kind === "checkout") range.checkouts += 1;
      }

      for (const d of visitDarts(visit.visit).slice(0, outcome.darts)) {
        const label = formatDart(d);
        fieldHits.set(label, (fieldHits.get(label) ?? 0) + 1);
        dartsWithField += 1;
      }
    }
  }

  return {
    games: gamesPlayed,
    wins: placeCounts[0],
    placeCounts,
    gamePoints,
    average: threeDartAverage(scored, darts),
    dartsThrown: darts,
    highestVisit,
    visitsOf100,
    visitsOf140,
    visitsOf180,
    highestCheckout,
    checkoutRanges: ranges,
    reliableUpTo: reliableCheckoutLimit(ranges),
    fieldHits,
    dartsWithField,
    averageByDay: [...byDay].sort(([a], [b]) => a.localeCompare(b))
      .map(([day, total]) => ({ day, average: threeDartAverage(total.points, total.darts) ?? 0 })),
  };
}

/**
 * The highest number of points left from which the player checks out
 * reliably: the top of the highest range for which it and every lower range
 * have at least {@linkcode MIN_ATTEMPTS} attempts and a checkout share of at
 * least {@linkcode RELIABLE_RATE}. `null` when even the lowest range falls short.
 */
export function reliableCheckoutLimit(ranges: readonly CheckoutRange[]): number | null {
  let limit: number | null = null;
  for (const range of ranges) {
    if (range.attempts < MIN_ATTEMPTS || range.checkouts / range.attempts < RELIABLE_RATE) break;
    limit = range.to;
  }
  return limit;
}
