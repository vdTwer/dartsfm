/**
 * A game as the game screen shows it, as plain JSON.
 *
 * The game page embeds one, and every dart posted to the server answers with
 * a fresh one, so the screen never reloads.
 *
 * @module
 */

import { formatDart, visitDarts, type VisitOutcome } from "./darts.ts";
import type { GameState } from "./game.ts";
import { threeDartAverage } from "./standings.ts";

export interface GameSnapshot {
  readonly finished: boolean;
  /** Whose turn it is, or `null` once the game is over. */
  readonly currentPlayerId: number | null;
  /** In throw order. */
  readonly players: readonly {
    readonly id: number;
    readonly name: string;
    /** Points left, the open visit's darts already taken off. */
    readonly remaining: number;
    /** 1 for the winner, `null` while still in the game. */
    readonly place: number | null;
    readonly dartsThrown: number;
    /** Three-dart average, `null` before the first dart. */
    readonly average: number | null;
    /** The player's last finished visit (Aufnahme), `null` before the first. A bust scores 0. */
    readonly lastVisit: { readonly kind: VisitOutcome["kind"]; readonly points: number } | null;
  }[];
  /** Labels (`T20`, `5` …) of the darts of the visit still being thrown. */
  readonly openDarts: readonly string[];
  /** The last visit that is over, or `null` before the first one. */
  readonly lastVisit: {
    readonly playerId: number;
    readonly kind: "scored" | "bust" | "checkout";
    readonly points: number;
    /** Labels of its darts; empty for a visit typed as a sum. */
    readonly darts: readonly string[];
  } | null;
}

/** Builds the snapshot of a replayed game. Unknown players are named "?". */
export function gameSnapshot(
  game: { readonly state: GameState },
  names: ReadonlyMap<number, string>,
): GameSnapshot {
  const { state } = game;
  const last = state.visits.at(-1);
  return {
    finished: state.isFinished,
    currentPlayerId: state.currentPlayerId,
    players: state.players.map((p) => {
      const own = state.visits.findLast((v) => v.playerId === p.playerId);
      return {
        id: p.playerId,
        name: names.get(p.playerId) ?? "?",
        remaining: p.remaining,
        place: p.place,
        dartsThrown: p.dartsThrown,
        average: threeDartAverage(p.pointsScored, p.dartsThrown),
        lastVisit: own ? { kind: own.outcome.kind, points: own.outcome.points } : null,
      };
    }),
    openDarts: state.openVisit ? visitDarts(state.openVisit.visit).map(formatDart) : [],
    lastVisit: last
      ? {
        playerId: last.playerId,
        kind: last.outcome.kind,
        points: last.outcome.points,
        darts: visitDarts(last.visit).map(formatDart),
      }
      : null,
  };
}
