/**
 * One game, rebuilt from its visits.
 *
 * The stored visits are the only truth about a game. Points left, whose turn
 * it is, places and tournament points are always derived here, so undoing a
 * visit can never leave them out of step.
 *
 * @module
 */

import { scoreVisit, type Visit, type VisitOutcome } from "./darts.ts";

/** How a game is played. Fixed when the game starts. */
export interface GameRules {
  /** 301, 501 or any other positive score. */
  readonly startScore: number;
  readonly doubleOut: boolean;
}

/** A visit as stored: who threw it and what was entered. */
export interface PlayedVisit {
  readonly playerId: number;
  readonly visit: Visit;
}

/** A visit after scoring, with the points the player needed before it. */
export interface ScoredVisit extends PlayedVisit {
  readonly remainingBefore: number;
  readonly outcome: VisitOutcome;
}

/** One player's progress in a game. */
export interface PlayerProgress {
  readonly playerId: number;
  readonly remaining: number;
  /** 1 for the winner. `null` while the player is still in the game. */
  readonly place: number | null;
  readonly dartsThrown: number;
  readonly pointsScored: number;
}

/** A game at a point in time. */
export interface GameState {
  /** In throw order. */
  readonly players: readonly PlayerProgress[];
  /** Whose turn it is, or `null` once the game is over. */
  readonly currentPlayerId: number | null;
  readonly isFinished: boolean;
  /** Player ids by place, best first. Complete once the game is over. */
  readonly placings: readonly number[];
  readonly visits: readonly ScoredVisit[];
}

/** Tournament points for a place: 5, 3, 2 and 1 for first to fourth, else 0. */
export function pointsForPlace(place: number): number {
  return [5, 3, 2, 1].at(place - 1) ?? 0;
}

/**
 * Replays a game.
 *
 * Players throw in `order`, skipping those who have checked out. When only
 * one player is left, that player takes last place and the game is over.
 *
 * @param options.order Player ids in throw order; at least two, no repeats.
 * @param options.visits In the order they were thrown.
 * @throws Error when a visit belongs to a player whose turn it is not, or comes
 *   after the game ended. The store only adds visits for the current player,
 *   so this means the stored data is broken.
 */
export function replayGame(
  options: { rules: GameRules; order: readonly number[]; visits: readonly PlayedVisit[] },
): GameState {
  const { rules, order, visits } = options;
  const players = order.map((playerId) => ({
    playerId,
    remaining: rules.startScore,
    place: null as number | null,
    dartsThrown: 0,
    pointsScored: 0,
  }));
  const placings: number[] = [];
  const scored: ScoredVisit[] = [];
  let turn = 0;

  for (const played of visits) {
    const player = players[turn];
    if (placings.length === players.length || player.playerId !== played.playerId) {
      throw new Error(`Visit by player ${played.playerId} is out of turn.`);
    }
    const outcome = scoreVisit(played.visit, {
      remaining: player.remaining,
      doubleOut: rules.doubleOut,
    });
    scored.push({ ...played, remainingBefore: player.remaining, outcome });
    player.remaining -= outcome.points;
    player.pointsScored += outcome.points;
    player.dartsThrown += outcome.darts;

    if (outcome.kind === "checkout") {
      placings.push(player.playerId);
      player.place = placings.length;
      const stillIn = players.filter((p) => p.place === null);
      if (stillIn.length === 1) {
        placings.push(stillIn[0].playerId);
        stillIn[0].place = placings.length;
      }
    }
    turn = nextTurn(players, turn);
  }

  const isFinished = placings.length === players.length;
  return {
    players,
    currentPlayerId: isFinished ? null : players[turn].playerId,
    isFinished,
    placings,
    visits: scored,
  };
}

/** The index of the next player still in the game, or `from` if there is none. */
function nextTurn(players: readonly { place: number | null }[], from: number): number {
  for (let step = 1; step <= players.length; step++) {
    const index = (from + step) % players.length;
    if (players[index].place === null) return index;
  }
  return from;
}
