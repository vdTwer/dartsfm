/**
 * Reads a tournament from the store and runs the domain rules over it.
 *
 * @module
 */

import { type GameState, replayGame } from "./domain/game.ts";
import { computeStandings, type StandingRow } from "./domain/standings.ts";
import type { Player, Store, StoredGame, Tournament } from "./store.ts";

/** A stored game together with its replayed state. */
export interface ReplayedGame {
  readonly stored: StoredGame;
  readonly state: GameState;
}

/** A tournament with everything the overview needs. */
export interface TournamentView {
  readonly tournament: Tournament;
  /** Oldest first. */
  readonly games: readonly ReplayedGame[];
  readonly standings: readonly StandingRow[];
  /** The game being played, if any. A tournament has at most one. */
  readonly openGame: ReplayedGame | null;
  readonly startPoints: ReadonlyMap<number, number>;
}

export function replay(stored: StoredGame): ReplayedGame {
  return { stored, state: replayGame({ rules: stored.rules, order: stored.order, visits: stored.visits }) };
}

/**
 * Loads a tournament.
 *
 * The table lists every player who has imported points or played in it, and
 * while the tournament runs, every active player.
 */
export function loadTournament(
  store: Store,
  tournament: Tournament,
  players: readonly Player[],
): TournamentView {
  const games = store.listGames(tournament.id).map(replay);
  const startPoints = store.getStartPoints(tournament.id);
  const involved = new Set([...startPoints.keys(), ...games.flatMap((g) => g.stored.order)]);
  const playerIds = players
    .filter((p) => involved.has(p.id) || (p.active && tournament.endedAt === null))
    .map((p) => p.id);
  return {
    tournament,
    games,
    standings: computeStandings({ playerIds, startPoints, games: games.map((g) => g.state) }),
    openGame: games.find((g) => !g.state.isFinished) ?? null,
    startPoints,
  };
}

/** `YYYY-MM-DD` for `now` in `timeZone`. */
export function dayIn(now: Date, timeZone: string): string {
  // The en-CA locale writes dates as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" })
    .format(now);
}
