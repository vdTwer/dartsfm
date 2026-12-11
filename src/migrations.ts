/**
 * The database schema, as a list of migrations.
 *
 * The database records how many migrations it has run in SQLite's
 * `user_version`. At every start {@linkcode migrate} runs the ones it has not
 * run yet, in order, each in its own transaction.
 *
 * Rules for changing the schema:
 * - Never edit or reorder a migration once it is merged: real databases have
 *   already run it. Add a new one at the end instead.
 * - A migration keeps all data. Where data must change shape, it moves it.
 *
 * @module
 */

import type { DatabaseSync } from "node:sqlite";

export interface Migration {
  /** What the migration does, for error messages. */
  readonly name: string;
  readonly sql: string;
}

/** Migration `i` brings the database to version `i + 1`. */
export const MIGRATIONS: readonly Migration[] = [
  {
    // The schema of the first release. Databases from that release already
    // have these tables (at version 0), so every statement must be a no-op there.
    name: "first schema",
    sql: `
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
      create table if not exists visits (
        id integer primary key,
        game_id integer not null references games(id) on delete cascade,
        seq integer not null,
        player_id integer not null references players(id),
        visit text not null,
        unique (game_id, seq)
      );
    `,
  },
  {
    // Visits kept their darts as JSON. Now every dart is its own row, with
    // the time it was thrown. Old darts are copied as they were entered; they
    // have no time. Visits typed as a sum (such as "60") keep only the sum:
    // which darts made it is unknown, so none are made up. The old keypad
    // also took visits of fewer than three darts as a whole visit; those are
    // marked ended_early, so they never take another dart.
    name: "one row per dart",
    sql: `
      alter table visits rename to visits_json;

      create table visits (
        id integer primary key,
        game_id integer not null references games(id) on delete cascade,
        seq integer not null,
        player_id integer not null references players(id),
        -- Set only for a visit typed as a sum; such a visit has no darts.
        total integer,
        darts_used integer,
        ends_on_double integer,
        -- 1 for a visit of darts that ended with fewer than three listed.
        ended_early integer not null default 0 check (ended_early in (0, 1)),
        unique (game_id, seq),
        check ((total is null) = (darts_used is null) and (total is null) = (ends_on_double is null))
      );

      -- position is 1 to 3 within the visit. thrown_at is an ISO time, or
      -- null for darts entered before darts were saved one by one.
      create table darts (
        id integer primary key,
        visit_id integer not null references visits(id) on delete cascade,
        position integer not null check (position between 1 and 3),
        segment integer not null check (segment between 0 and 20 or segment = 25),
        multiplier integer not null check (multiplier between 1 and 3),
        thrown_at text,
        unique (visit_id, position),
        check (segment != 0 or multiplier = 1),
        check (segment != 25 or multiplier != 3)
      );

      insert into visits (id, game_id, seq, player_id, total, darts_used, ends_on_double, ended_early)
      select id, game_id, seq, player_id,
        iif(json_extract(visit, '$.kind') = 'total', json_extract(visit, '$.total'), null),
        iif(json_extract(visit, '$.kind') = 'total', json_extract(visit, '$.dartsUsed'), null),
        iif(json_extract(visit, '$.kind') = 'total', json_extract(visit, '$.endsOnDouble'), null),
        json_extract(visit, '$.kind') = 'darts' and json_array_length(visit, '$.darts') < 3
      from visits_json;

      insert into darts (visit_id, position, segment, multiplier)
      select v.id, d.key + 1, json_extract(d.value, '$.segment'), json_extract(d.value, '$.multiplier')
      from visits_json v, json_each(v.visit, '$.darts') d
      where json_extract(v.visit, '$.kind') = 'darts'
      order by v.id, d.key;

      drop table visits_json;
    `,
  },
  {
    // A friendly game (Freundschaftsspiel) belongs to no tournament: its
    // tournament_id is null. SQLite cannot drop a not-null constraint, so the
    // table is rebuilt as its guide to schema changes describes. The tables
    // that reference games name it, so they point at the new table.
    name: "friendly games",
    sql: `
      create table games_new (
        id integer primary key,
        -- null for a friendly game, which counts for no tournament.
        tournament_id integer references tournaments(id),
        number integer not null,
        day text not null,
        start_score integer not null,
        double_out integer not null,
        order_rule text not null,
        created_at text not null
      );
      insert into games_new (id, tournament_id, number, day, start_score, double_out, order_rule, created_at)
      select id, tournament_id, number, day, start_score, double_out, order_rule, created_at from games;
      drop table games;
      alter table games_new rename to games;
    `,
  },
];

/**
 * Brings the database up to the latest version.
 *
 * Each migration runs in a transaction with foreign keys switched off (as
 * SQLite's guide to schema changes asks), and is rolled back unless every
 * foreign key still holds afterward.
 *
 * @throws when the database is newer than this code, or a migration fails.
 *   Migrations that ran before the failing one stay applied.
 */
export function migrate(db: DatabaseSync, migrations: readonly Migration[] = MIGRATIONS): void {
  const current = Number((db.prepare("pragma user_version").get() as { user_version: number }).user_version);
  if (current > migrations.length) {
    throw new Error(
      `The database is at version ${current}, but this app only knows ${migrations.length}. Use a newer app.`,
    );
  }
  db.exec("pragma foreign_keys = off");
  try {
    for (const [index, migration] of migrations.entries()) {
      const version = index + 1;
      if (version <= current) continue;
      db.exec("begin");
      try {
        db.exec(migration.sql);
        const broken = db.prepare("pragma foreign_key_check").all();
        if (broken.length > 0) throw new Error(`${broken.length} foreign keys broken`);
        db.exec(`pragma user_version = ${version}`);
        db.exec("commit");
      } catch (error) {
        db.exec("rollback");
        throw new Error(`Migration ${version} (${migration.name}) failed`, { cause: error });
      }
    }
  } finally {
    db.exec("pragma foreign_keys = on");
  }
}
