/**
 * One game, rebuilt from its visits.
 *
 * The stored visits are the only truth about a game. Points left, whose turn
 * it is, places and tournament points are always derived here, so undoing a
 * dart can never leave them out of step.
 *
 * @module
 */

import { scoreVisit, type Visit, visitDarts, type VisitOutcome } from "./darts.ts";

/** Darts in a full visit. */
export const DARTS_PER_VISIT = 3;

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
  /** Visits that are over, in the order they were thrown. */
  readonly visits: readonly ScoredVisit[];
  /**
   * The current player's visit while it still takes darts, else `null`.
   * Its points already count in the player's `remaining`.
   */
  readonly openVisit: ScoredVisit | null;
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
 * A visit is over after three darts, a bust or a checkout, or when it
 * `endedEarly`. Only the last visit can be open: its player keeps the turn,
 * and its darts count as they are.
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
  let openVisit: ScoredVisit | null = null;
  let turn = 0;

  for (const [index, played] of visits.entries()) {
    const player = players[turn];
    if (placings.length === players.length || player.playerId !== played.playerId) {
      throw new Error(`Visit by player ${played.playerId} is out of turn.`);
    }
    const scoredVisit: ScoredVisit = {
      ...played,
      remainingBefore: player.remaining,
      outcome: scoreVisit(played.visit, { remaining: player.remaining, doubleOut: rules.doubleOut }),
    };
    const { outcome } = scoredVisit;
    if (index === visits.length - 1 && isOpen(scoredVisit)) {
      openVisit = { ...scoredVisit, outcome: { ...outcome, darts: visitDarts(played.visit).length } };
      player.remaining -= outcome.points;
      player.pointsScored += outcome.points;
      player.dartsThrown += openVisit.outcome.darts;
      break;
    }
    scored.push(scoredVisit);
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
    openVisit,
  };
}

/** Whether a visit, if it is the last one, still takes darts. */
function isOpen(visit: ScoredVisit): boolean {
  return visit.visit.kind === "darts" && !visit.visit.endedEarly &&
    visit.visit.darts.length < DARTS_PER_VISIT && visit.outcome.kind === "scored";
}

/** The index of the next player still in the game, or `from` if there is none. */
function nextTurn(players: readonly { place: number | null }[], from: number): number {
  for (let step = 1; step <= players.length; step++) {
    const index = (from + step) % players.length;
    if (players[index].place === null) return index;
  }
  return from;
}
