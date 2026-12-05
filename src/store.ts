/**
 * Everything the app keeps, in one SQLite file.
 *
 * This is the only module that reads or writes the database. Methods are
 * either commands (they change data and return at most a new id) or queries
 * (they only read).
 *
 * @module
 */

import { DatabaseSync } from "node:sqlite";
import type { Visit } from "./domain/darts.ts";
import type { GameRules, PlayedVisit } from "./domain/game.ts";
import type { OrderRule } from "./domain/order.ts";

export interface Player {
  readonly id: number;
  readonly name: string;
  /** Inactive players keep their history but are not offered for new games. */
  readonly active: boolean;
}

export interface Tournament {
  readonly id: number;
  readonly name: string;
  /** ISO timestamps. `endedAt` is `null` while the tournament runs. */
  readonly startedAt: string;
  readonly endedAt: string | null;
}

/** A game as stored. Its state comes from replaying `visits`. */
export interface StoredGame {
  readonly id: number;
  readonly tournamentId: number;
  /** 1 for the tournament's first game. */
  readonly number: number;
  /** `YYYY-MM-DD` in the app's time zone. */
  readonly day: string;
  readonly rules: GameRules;
  /** Player ids in throw order. */
  readonly order: readonly number[];
  readonly orderRule: OrderRule;
  readonly createdAt: string;
  readonly visits: readonly PlayedVisit[];
}

const SCHEMA = `
  create table if not exists settings (
    key text primary key,
    value text not null
  );
  create table if not exists sessions (
    token text primary key,
    expires_at integer not null
  );
  create table if not exists players (
    id integer primary key,
    name text not null unique collate nocase,
    active integer not null default 1
  );
  -- Invariant: at most one tournament has ended_at null.
  create table if not exists tournaments (
    id integer primary key,
    name text not null,
    started_at text not null,
    ended_at text
  );
  create table if not exists start_points (
    tournament_id integer not null references tournaments(id),
    player_id integer not null references players(id),
    points integer not null,
    primary key (tournament_id, player_id)
  );
  create table if not exists games (
    id integer primary key,
    tournament_id integer not null references tournaments(id),
    number integer not null,
    day text not null,
    start_score integer not null,
    double_out integer not null,
    order_rule text not null,
    created_at text not null
  );
  create table if not exists game_players (
    game_id integer not null references games(id) on delete cascade,
    player_id integer not null references players(id),
    position integer not null,
    primary key (game_id, player_id)
  );
  -- Invariant: replaying a game's visits in seq order never throws
  -- (see replayGame). Only visits for the current player are added.
  create table if not exists visits (
    id integer primary key,
    game_id integer not null references games(id) on delete cascade,
    seq integer not null,
    player_id integer not null references players(id),
    visit text not null,
    unique (game_id, seq)
  );
`;

type Row = Record<string, string | number | null>;

/** The app's data. Open one per process. */
export class Store {
  #db: DatabaseSync;

  /** Opens (and if needed creates) the database at `path`; `:memory:` for tests. */
  constructor(path: string) {
    this.#db = new DatabaseSync(path);
    this.#db.exec("pragma foreign_keys = on; pragma journal_mode = wal;");
    this.#db.exec(SCHEMA);
  }

  close(): void {
    this.#db.close();
  }

  // Settings

  getSetting(key: string): string | null {
    const row = this.#get("select value from settings where key = ?", key);
    return row ? String(row.value) : null;
  }

  setSetting(key: string, value: string): void {
    this.#run(
      "insert into settings (key, value) values (?, ?) on conflict (key) do update set value = excluded.value",
      key,
      value,
    );
  }

  // Sessions

  /** Expiry of a session in milliseconds since 1970, or `null` if there is none. */
  getSessionExpiry(token: string): number | null {
    const row = this.#get("select expires_at from sessions where token = ?", token);
    return row ? Number(row.expires_at) : null;
  }

  /** Creates the session or moves its expiry. */
  saveSession(token: string, expiresAt: number): void {
    this.#run(
      "insert into sessions (token, expires_at) values (?, ?) on conflict (token) do update set expires_at = excluded.expires_at",
      token,
      expiresAt,
    );
  }

  deleteSession(token: string): void {
    this.#run("delete from sessions where token = ?", token);
  }

  /** Signs out every device but the one holding `token`. */
  deleteOtherSessions(token: string): void {
    this.#run("delete from sessions where token != ?", token);
  }

  /** Drops sessions that ended at or before `now` (ms since epoch). */
  deleteExpiredSessions(now: number): void {
    this.#run("delete from sessions where expires_at <= ?", now);
  }

  // Players

  /** All players, sorted by name. */
  listPlayers(): Player[] {
    return this.#all("select id, name, active from players order by name collate nocase")
      .map((row) => ({ id: Number(row.id), name: String(row.name), active: row.active === 1 }));
  }

  /** @throws when a player with that name (any case) exists. */
  addPlayer(name: string): number {
    return Number(this.#run("insert into players (name) values (?)", name).lastInsertRowid);
  }

  /** @throws when another player has that name. */
  renamePlayer(id: number, name: string): void {
    this.#run("update players set name = ? where id = ?", name, id);
  }

  setPlayerActive(id: number, active: boolean): void {
    this.#run("update players set active = ? where id = ?", active ? 1 : 0, id);
  }

  // Tournaments

  /** All tournaments, newest first. */
  listTournaments(): Tournament[] {
    return this.#all("select * from tournaments order by id desc").map(toTournament);
  }

  getTournament(id: number): Tournament | null {
    const row = this.#get("select * from tournaments where id = ?", id);
    return row ? toTournament(row) : null;
  }

  /** The running tournament, or `null` between tournaments. */
  activeTournament(): Tournament | null {
    const row = this.#get("select * from tournaments where ended_at is null");
    return row ? toTournament(row) : null;
  }

  /** @throws when a tournament is still running. */
  createTournament(name: string, startedAt: string): number {
    if (this.activeTournament()) throw new Error("A tournament is still running.");
    return Number(
      this.#run("insert into tournaments (name, started_at) values (?, ?)", name, startedAt).lastInsertRowid,
    );
  }

  renameTournament(id: number, name: string): void {
    this.#run("update tournaments set name = ? where id = ?", name, id);
  }

  endTournament(id: number, endedAt: string): void {
    this.#run("update tournaments set ended_at = ? where id = ?", endedAt, id);
  }

  /** Imported points by player id. Players without an entry have 0. */
  getStartPoints(tournamentId: number): Map<number, number> {
    const rows = this.#all(
      "select player_id, points from start_points where tournament_id = ?",
      tournamentId,
    );
    return new Map(rows.map((row) => [Number(row.player_id), Number(row.points)]));
  }

  /** Replaces all imported points of a tournament. */
  setStartPoints(tournamentId: number, points: ReadonlyMap<number, number>): void {
    this.#transaction(() => {
      this.#run("delete from start_points where tournament_id = ?", tournamentId);
      for (const [playerId, value] of points) {
        if (value === 0) continue;
        this.#run(
          "insert into start_points (tournament_id, player_id, points) values (?, ?, ?)",
          tournamentId,
          playerId,
          value,
        );
      }
    });
  }

  // Games

  /** Starts a game with the next number in its tournament. */
  createGame(game: {
    tournamentId: number;
    day: string;
    rules: GameRules;
    order: readonly number[];
    orderRule: OrderRule;
    createdAt: string;
  }): number {
    return this.#transaction(() => {
      const last = this.#get("select max(number) as n from games where tournament_id = ?", game.tournamentId);
      const id = Number(
        this.#run(
          `insert into games (tournament_id, number, day, start_score, double_out, order_rule, created_at)
           values (?, ?, ?, ?, ?, ?, ?)`,
          game.tournamentId,
          Number(last?.n ?? 0) + 1,
          game.day,
          game.rules.startScore,
          game.rules.doubleOut ? 1 : 0,
          game.orderRule,
          game.createdAt,
        ).lastInsertRowid,
      );
      game.order.forEach((playerId, position) => {
        this.#run(
          "insert into game_players (game_id, player_id, position) values (?, ?, ?)",
          id,
          playerId,
          position,
        );
      });
      return id;
    });
  }

  getGame(id: number): StoredGame | null {
    return this.#loadGames("where g.id = ?", id).at(0) ?? null;
  }

  /** A tournament's games, oldest first. */
  listGames(tournamentId: number): StoredGame[] {
    return this.#loadGames("where g.tournament_id = ?", tournamentId);
  }

  /** Every game of every tournament, oldest first. */
  listAllGames(): StoredGame[] {
    return this.#loadGames("");
  }

  deleteGame(id: number): void {
    this.#run("delete from games where id = ?", id);
  }

  /**
   * Appends a visit. The caller must have checked, by replaying the game, that
   * it is `playerId`'s turn and the game is not over.
   */
  addVisit(gameId: number, playerId: number, visit: Visit): void {
    this.#run(
      `insert into visits (game_id, seq, player_id, visit)
       values (?, (select coalesce(max(seq), 0) + 1 from visits where game_id = ?), ?, ?)`,
      gameId,
      gameId,
      playerId,
      JSON.stringify(visit),
    );
  }

  /** Removes a game's latest visit, if it has one. */
  deleteLastVisit(gameId: number): void {
    this.#run(
      "delete from visits where game_id = ? and seq = (select max(seq) from visits where game_id = ?)",
      gameId,
      gameId,
    );
  }

  #loadGames(where: string, ...params: number[]): StoredGame[] {
    const games = this.#all(`select g.* from games g ${where} order by g.id`, ...params);
    if (games.length === 0) return [];
    const ids = games.map((g) => Number(g.id));
    const marks = ids.map(() => "?").join(",");
    const players = this.#all(
      `select game_id, player_id from game_players where game_id in (${marks}) order by game_id, position`,
      ...ids,
    );
    const visits = this.#all(
      `select game_id, player_id, visit from visits where game_id in (${marks}) order by game_id, seq`,
      ...ids,
    );
    return games.map((g) => ({
      id: Number(g.id),
      tournamentId: Number(g.tournament_id),
      number: Number(g.number),
      day: String(g.day),
      rules: { startScore: Number(g.start_score), doubleOut: g.double_out === 1 },
      order: players.filter((p) => p.game_id === g.id).map((p) => Number(p.player_id)),
      orderRule: String(g.order_rule) as OrderRule,
      createdAt: String(g.created_at),
      visits: visits.filter((v) => v.game_id === g.id)
        .map((v) => ({ playerId: Number(v.player_id), visit: JSON.parse(String(v.visit)) as Visit })),
    }));
  }

  #run(sql: string, ...params: (string | number)[]) {
    return this.#db.prepare(sql).run(...params);
  }

  #get(sql: string, ...params: (string | number)[]): Row | undefined {
    return this.#db.prepare(sql).get(...params) as Row | undefined;
  }

  #all(sql: string, ...params: (string | number)[]): Row[] {
    return this.#db.prepare(sql).all(...params) as Row[];
  }

  #transaction<T>(work: () => T): T {
    this.#db.exec("begin");
    try {
      const result = work();
      this.#db.exec("commit");
      return result;
    } catch (error) {
      this.#db.exec("rollback");
      throw error;
    }
  }
}

function toTournament(row: Row): Tournament {
  return {
    id: Number(row.id),
    name: String(row.name),
    startedAt: String(row.started_at),
    endedAt: row.ended_at === null ? null : String(row.ended_at),
  };
}
