/**
 * Everything the app keeps, in one SQLite file.
 *
 * This is the only module that reads or writes the database. Methods are
 * either commands (they change data and return at most a new id) or queries
 * (they only read). The schema lives in `migrations.ts`.
 *
 * Invariants the commands keep:
 * - At most one tournament has `ended_at` null.
 * - Replaying a game's visits in `seq` order never throws (see `replayGame`):
 *   callers only add darts and visits for the current player.
 * - A visit has a `total` or at least one dart, never both.
 *
 * @module
 */

import { DatabaseSync } from "node:sqlite";
import type { Dart, Visit } from "./domain/darts.ts";
import type { GameRules, PlayedVisit } from "./domain/game.ts";
import type { OrderRule } from "./domain/order.ts";
import { migrate } from "./migrations.ts";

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
  /**
   * `null` for a friendly game (Freundschaftsspiel): it counts for no
   * tournament, neither its points nor its throw order nor its statistics.
   */
  readonly tournamentId: number | null;
  /** 1 for the tournament's first game; friendly games are numbered among themselves. */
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

/** When a stored dart was thrown; its field comes with its game's visits. */
export interface StoredDart {
  readonly gameId: number;
  /** The visit's place in its game, from 1. */
  readonly visitSeq: number;
  /** 1 to 3 within the visit. */
  readonly position: number;
  /** ISO time, or `null` for darts entered before each dart was saved. */
  readonly thrownAt: string | null;
}

type Row = Record<string, string | number | null>;

/** The app's data. Open one per process. */
export class Store {
  #db: DatabaseSync;

  /**
   * Opens the database at `path` (`:memory:` for tests), creating it if needed,
   * and brings its schema up to date.
   */
  constructor(path: string) {
    this.#db = new DatabaseSync(path);
    this.#db.exec("pragma journal_mode = wal");
    migrate(this.#db);
    this.#db.exec("pragma foreign_keys = on");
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

  /** Starts a game with the next number in its tournament, or among friendly games. */
  createGame(game: {
    tournamentId: number | null;
    day: string;
    rules: GameRules;
    order: readonly number[];
    orderRule: OrderRule;
    createdAt: string;
  }): number {
    return this.#transaction(() => {
      const last = this.#get(
        "select max(number) as n from games where tournament_id is ?",
        game.tournamentId,
      );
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

  /** Friendly games, oldest first. */
  listFriendlyGames(): StoredGame[] {
    return this.#loadGames("where g.tournament_id is null");
  }

  /** Every game, friendly ones included, oldest first. */
  listAllGames(): StoredGame[] {
    return this.#loadGames("");
  }

  deleteGame(id: number): void {
    this.#run("delete from games where id = ?", id);
  }

  /**
   * Appends a whole visit, as typed. The caller must have checked, by
   * replaying the game, that it is `playerId`'s turn, no visit is open and
   * the game is not over.
   */
  addVisit(gameId: number, playerId: number, visit: Visit, at: string): void {
    this.#transaction(() => {
      const visitId = this.#insertVisit(gameId, playerId, visit.kind === "total" ? visit : null);
      if (visit.kind === "darts") {
        visit.darts.forEach((d, index) => this.#insertDart(visitId, index + 1, d, at));
      }
    });
  }

  /**
   * Records one dart.
   *
   * @param options.newVisit `true` starts a visit with this dart; `false`
   *   adds it to the game's last visit. The caller decides by replaying the
   *   game: a new visit when none is open, and only for the current player.
   */
  addDart(
    gameId: number,
    options: { playerId: number; dart: Dart; thrownAt: string; newVisit: boolean },
  ): void {
    this.#transaction(() => {
      if (options.newVisit) {
        this.#insertDart(
          this.#insertVisit(gameId, options.playerId, null),
          1,
          options.dart,
          options.thrownAt,
        );
        return;
      }
      const last = this.#get(
        `select v.id, v.total, count(d.id) as darts from visits v left join darts d on d.visit_id = v.id
         where v.game_id = ? group by v.id order by v.seq desc limit 1`,
        gameId,
      );
      if (!last || last.total !== null) throw new Error(`Game ${gameId} has no visit to add a dart to.`);
      this.#insertDart(Number(last.id), Number(last.darts) + 1, options.dart, options.thrownAt);
    });
  }

  /**
   * Removes the game's last dart, and its visit once that has no darts left.
   * A visit typed as a sum goes as a whole. Does nothing for a game without visits.
   */
  deleteLastDart(gameId: number): void {
    this.#transaction(() => {
      const last = this.#get(
        "select id, total from visits where game_id = ? order by seq desc limit 1",
        gameId,
      );
      if (!last) return;
      if (last.total === null) {
        this.#run(
          "delete from darts where visit_id = ? and position = (select max(position) from darts where visit_id = ?)",
          last.id!,
          last.id!,
        );
      }
      this.#run(
        "delete from visits where id = ? and not exists (select 1 from darts where visit_id = ?)",
        last.id!,
        last.id!,
      );
    });
  }

  /** Every dart of every game, in the order thrown, for export. */
  listAllDarts(): StoredDart[] {
    return this.#all(
      `select v.game_id, v.seq, d.position, d.thrown_at from darts d join visits v on v.id = d.visit_id
       order by v.game_id, v.seq, d.position`,
    ).map((row) => ({
      gameId: Number(row.game_id),
      visitSeq: Number(row.seq),
      position: Number(row.position),
      thrownAt: row.thrown_at === null ? null : String(row.thrown_at),
    }));
  }

  #insertVisit(
    gameId: number,
    playerId: number,
    total: { total: number; dartsUsed: number; endsOnDouble: boolean } | null,
  ): number {
    return Number(
      this.#run(
        `insert into visits (game_id, seq, player_id, total, darts_used, ends_on_double)
         values (?, (select coalesce(max(seq), 0) + 1 from visits where game_id = ?), ?, ?, ?, ?)`,
        gameId,
        gameId,
        playerId,
        total?.total ?? null,
        total?.dartsUsed ?? null,
        total === null ? null : total.endsOnDouble ? 1 : 0,
      ).lastInsertRowid,
    );
  }

  #insertDart(visitId: number, position: number, d: Dart, thrownAt: string): void {
    this.#run(
      "insert into darts (visit_id, position, segment, multiplier, thrown_at) values (?, ?, ?, ?, ?)",
      visitId,
      position,
      d.segment,
      d.multiplier,
      thrownAt,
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
      `select id, game_id, player_id, total, darts_used, ends_on_double, ended_early from visits
       where game_id in (${marks}) order by game_id, seq`,
      ...ids,
    );
    const darts = this.#all(
      `select d.visit_id, d.segment, d.multiplier from darts d join visits v on v.id = d.visit_id
       where v.game_id in (${marks}) order by d.visit_id, d.position`,
      ...ids,
    );
    return games.map((g) => ({
      id: Number(g.id),
      tournamentId: g.tournament_id === null ? null : Number(g.tournament_id),
      number: Number(g.number),
      day: String(g.day),
      rules: { startScore: Number(g.start_score), doubleOut: g.double_out === 1 },
      order: players.filter((p) => p.game_id === g.id).map((p) => Number(p.player_id)),
      orderRule: String(g.order_rule) as OrderRule,
      createdAt: String(g.created_at),
      visits: visits.filter((v) => v.game_id === g.id).map((v) => ({
        playerId: Number(v.player_id),
        visit: toVisit(v, darts.filter((d) => d.visit_id === v.id)),
      })),
    }));
  }

  #run(sql: string, ...params: (string | number | null)[]) {
    return this.#db.prepare(sql).run(...params);
  }

  #get(sql: string, ...params: (string | number | null)[]): Row | undefined {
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

/** A visit from its row and its dart rows in order. */
function toVisit(row: Row, darts: readonly Row[]): Visit {
  if (row.total !== null) {
    return {
      kind: "total",
      total: Number(row.total),
      dartsUsed: Number(row.darts_used) as 1 | 2 | 3,
      endsOnDouble: row.ends_on_double === 1,
    };
  }
  const visit: Visit = {
    kind: "darts",
    darts: darts.map((d) => ({ segment: Number(d.segment), multiplier: Number(d.multiplier) as 1 | 2 | 3 })),
  };
  return row.ended_early === 1 ? { ...visit, endedEarly: true } : visit;
}

function toTournament(row: Row): Tournament {
  return {
    id: Number(row.id),
    name: String(row.name),
    startedAt: String(row.started_at),
    endedAt: row.ended_at === null ? null : String(row.ended_at),
  };
}
