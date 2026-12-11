import { assertEquals, assertThrows } from "@std/assert";
import { DatabaseSync } from "node:sqlite";
import type { Dart } from "./domain/darts.ts";
import { migrate, type Migration, MIGRATIONS } from "./migrations.ts";
import { Store } from "./store.ts";
import { replay } from "./tournament.ts";

const T20: Dart = { segment: 20, multiplier: 3 };
const D20: Dart = { segment: 20, multiplier: 2 };
const BULL: Dart = { segment: 25, multiplier: 2 };
const MISS: Dart = { segment: 0, multiplier: 1 };
const S20: Dart = { segment: 20, multiplier: 1 };
const S1: Dart = { segment: 1, multiplier: 1 };

/**
 * Writes a database as the first release left it: its tables, user_version 0,
 * and one finished game whose visits are JSON, typed both ways. The visit
 * "20+1" is shorter than three darts, as the old keypad allowed.
 */
function firstReleaseDatabase(path: string): void {
  const db = new DatabaseSync(path);
  db.exec(MIGRATIONS[0].sql);
  const json = (value: unknown) => JSON.stringify(value);
  db.exec(`
    insert into players (id, name) values (1, 'Anna'), (2, 'Ben');
    insert into tournaments (id, name, started_at) values (1, 'Winter', '2026-12-05T18:00:00.000Z');
    insert into games (id, tournament_id, number, day, start_score, double_out, order_rule, created_at)
      values (1, 1, 1, '2026-12-05', 301, 0, 'random', '2026-12-05T18:05:00.000Z');
    insert into game_players (game_id, player_id, position) values (1, 2, 0), (1, 1, 1);
    insert into visits (game_id, seq, player_id, visit) values
      (1, 1, 2, '${json({ kind: "total", total: 180, dartsUsed: 3, endsOnDouble: false })}'),
      (1, 2, 1, '${json({ kind: "darts", darts: [T20, BULL, MISS] })}'),
      (1, 3, 2, '${json({ kind: "darts", darts: [S20, S1] })}'),
      (1, 4, 1, '${json({ kind: "total", total: 60, dartsUsed: 3, endsOnDouble: false })}'),
      (1, 5, 2, '${json({ kind: "darts", darts: [T20, D20] })}');
  `);
  assertEquals(db.prepare("pragma user_version").get(), { user_version: 0 });
  db.close();
}

async function withTempDir(work: (dir: string) => void): Promise<void> {
  const dir = await Deno.makeTempDir();
  try {
    work(dir);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
}

Deno.test("a first-release database keeps every visit and gets one row per dart", () =>
  withTempDir((dir) => {
    const path = `${dir}/darts.db`;
    firstReleaseDatabase(path);

    const store = new Store(path);
    const game = store.getGame(1)!;
    assertEquals(game.visits, [
      { playerId: 2, visit: { kind: "total", total: 180, dartsUsed: 3, endsOnDouble: false } },
      { playerId: 1, visit: { kind: "darts", darts: [T20, BULL, MISS] } },
      { playerId: 2, visit: { kind: "darts", darts: [S20, S1], endedEarly: true } },
      { playerId: 1, visit: { kind: "total", total: 60, dartsUsed: 3, endsOnDouble: false } },
      { playerId: 2, visit: { kind: "darts", darts: [T20, D20], endedEarly: true } },
    ]);
    const { state } = replay(game);
    assertEquals(state.placings, [2, 1]);
    assertEquals(state.players.map((p) => [p.remaining, p.dartsThrown]), [[0, 8], [131, 6]]);
    assertEquals(state.openVisit, null);

    // Old darts have no time; none were made up for the typed sums.
    const darts = store.listAllDarts();
    assertEquals(darts.length, 7);
    assertEquals(darts.every((d) => d.thrownAt === null), true);
    store.close();

    const db = new DatabaseSync(path);
    assertEquals(db.prepare("pragma user_version").get(), { user_version: MIGRATIONS.length });
    assertEquals(db.prepare("pragma foreign_key_check").all(), []);
    db.close();

    // Opening again runs nothing and changes nothing.
    const again = new Store(path);
    assertEquals(again.getGame(1), game);
    again.close();
  }));

Deno.test("after the games table is rebuilt, its games keep their visits and delete with them", () =>
  withTempDir((dir) => {
    const path = `${dir}/darts.db`;
    firstReleaseDatabase(path);
    const store = new Store(path);
    assertEquals(store.getGame(1)!.tournamentId, 1);
    assertEquals(store.listFriendlyGames(), []);

    const friendly = store.createGame({
      tournamentId: null,
      day: "2026-12-06",
      rules: { startScore: 301, doubleOut: false },
      order: [1, 2],
      orderRule: "random",
      createdAt: "2026-12-06T18:00:00.000Z",
    });
    store.addDart(friendly, { playerId: 1, dart: T20, thrownAt: "2026-12-06T18:01:00.000Z", newVisit: true });
    assertEquals(store.listFriendlyGames().map((g) => [g.id, g.number, g.tournamentId]), [[
      friendly,
      1,
      null,
    ]]);
    assertEquals(store.listGames(1).map((g) => g.id), [1], "a friendly game is in no tournament");

    store.deleteGame(1);
    assertEquals(
      store.listAllDarts().map((d) => d.gameId),
      [friendly],
      "deleting a game still deletes its darts",
    );
    store.close();
  }));

Deno.test("a new database gets the latest schema", () => {
  const db = new DatabaseSync(":memory:");
  migrate(db);
  assertEquals(db.prepare("pragma user_version").get(), { user_version: MIGRATIONS.length });
  db.close();
});

Deno.test("migrate refuses a database newer than the app", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(`pragma user_version = ${MIGRATIONS.length + 1}`);
  assertThrows(() => migrate(db), Error, "Use a newer app");
  db.close();
});

Deno.test("a failing migration leaves the database at the version before it", () => {
  const db = new DatabaseSync(":memory:");
  const migrations: Migration[] = [
    { name: "table", sql: "create table t (x integer)" },
    { name: "broken", sql: "insert into t values (1); select * from missing;" },
  ];
  assertThrows(() => migrate(db, migrations), Error, "Migration 2 (broken) failed");
  assertEquals(db.prepare("pragma user_version").get(), { user_version: 1 });
  assertEquals(db.prepare("select count(*) as n from t").get(), { n: 0 });
  db.close();
});
