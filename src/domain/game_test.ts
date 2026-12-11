import { assertEquals, assertThrows } from "@std/assert";
import { parseVisit, type Visit } from "./darts.ts";
import { type PlayedVisit, pointsForPlace, replayGame } from "./game.ts";
import { proposeOrder } from "./order.ts";
import { computeStandings } from "./standings.ts";
import { computePlayerStats, reliableCheckoutLimit } from "./stats.ts";

const ANNA = 1, BEN = 2, CLARA = 3;
const rules = { startScore: 301, doubleOut: false };

function visit(text: string): Visit {
  const parsed = parseVisit(text);
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.value;
}

function play(...turns: [number, string][]): PlayedVisit[] {
  return turns.map(([playerId, text]) => ({ playerId, visit: visit(text) }));
}

/** Anna wins, Ben is second, Clara is left over and third. */
const finishedVisits = play(
  [ANNA, "180"],
  [BEN, "100"],
  [CLARA, "60"],
  [ANNA, "T20+T20+1"], // 121 checkout
  [BEN, "180"],
  [CLARA, "60"],
  [BEN, "T7"], // 21 checkout
);

Deno.test("pointsForPlace gives 5, 3, 2, 1, then 0", () => {
  assertEquals([1, 2, 3, 4, 5, 9].map(pointsForPlace), [5, 3, 2, 1, 0, 0]);
});

Deno.test("replayGame tracks turns, places and the end of the game", () => {
  const running = replayGame({ rules, order: [ANNA, BEN, CLARA], visits: finishedVisits.slice(0, 4) });
  assertEquals(running.isFinished, false);
  assertEquals(running.currentPlayerId, BEN);
  assertEquals(running.placings, [ANNA]);
  assertEquals(running.players.map((p) => p.remaining), [0, 201, 241]);

  const done = replayGame({ rules, order: [ANNA, BEN, CLARA], visits: finishedVisits });
  assertEquals(done.isFinished, true);
  assertEquals(done.currentPlayerId, null);
  assertEquals(done.placings, [ANNA, BEN, CLARA]);
  assertEquals(done.players.map((p) => [p.place, p.dartsThrown]), [[1, 6], [2, 7], [3, 6]]);
});

Deno.test("replayGame: a bust keeps the score", () => {
  const state = replayGame({
    rules: { startScore: 40, doubleOut: true },
    order: [ANNA, BEN],
    visits: play([ANNA, "20+19"]),
  });
  assertEquals(state.players[0].remaining, 40);
  assertEquals(state.visits[0].outcome.kind, "bust");
  assertEquals(state.currentPlayerId, BEN);
});

Deno.test("replayGame: the last visit stays open until three darts, a bust or a checkout", () => {
  const open = replayGame({ rules, order: [ANNA, BEN], visits: play([ANNA, "T20+5"]) });
  assertEquals(open.currentPlayerId, ANNA, "Anna keeps the turn");
  assertEquals(open.visits, []);
  assertEquals(open.openVisit?.outcome, { kind: "scored", points: 65, darts: 2 });
  assertEquals([open.players[0].remaining, open.players[0].dartsThrown], [236, 2], "the score is live");

  const full = replayGame({ rules, order: [ANNA, BEN], visits: play([ANNA, "T20+5+1"]) });
  assertEquals([full.currentPlayerId, full.openVisit], [BEN, null]);

  const bust = replayGame({
    rules: { startScore: 40, doubleOut: true },
    order: [ANNA, BEN],
    visits: play([ANNA, "T13+1"]),
  });
  assertEquals([bust.currentPlayerId, bust.openVisit, bust.players[0].remaining], [BEN, null, 40]);

  // Entered as a whole before every dart was saved: over, and three darts.
  const short = visit("T20+5");
  const old = replayGame({
    rules,
    order: [ANNA, BEN],
    visits: [{ playerId: ANNA, visit: short.kind === "darts" ? { ...short, endedEarly: true } : short }],
  });
  assertEquals([old.currentPlayerId, old.players[0].dartsThrown, old.openVisit], [BEN, 3, null]);
});

Deno.test("replayGame refuses a visit out of turn", () => {
  assertThrows(() => replayGame({ rules, order: [ANNA, BEN], visits: play([BEN, "20"]) }));
  assertThrows(() =>
    replayGame({
      rules: { startScore: 20, doubleOut: false },
      order: [ANNA, BEN],
      visits: play([ANNA, "20"], [BEN, "1"]),
    })
  );
});

Deno.test("proposeOrder follows the three rules", () => {
  const keep = <T>(items: readonly T[]) => [...items];
  const base = {
    players: [ANNA, BEN, CLARA],
    today: "2026-12-05",
    standingPlaces: new Map([[ANNA, 1], [BEN, 2], [CLARA, 3]]),
  };
  assertEquals(proposeOrder({ ...base, lastGame: null, hasHistory: false }, keep).rule, "random");
  assertEquals(
    proposeOrder(
      { ...base, lastGame: { day: "2026-12-05", placings: [BEN, CLARA, ANNA] }, hasHistory: true },
      keep,
    ),
    { order: [ANNA, CLARA, BEN], rule: "lastGameReversed" },
  );
  assertEquals(
    proposeOrder(
      { ...base, lastGame: { day: "2026-12-04", placings: [BEN, CLARA, ANNA] }, hasHistory: true },
      keep,
    ),
    { order: [CLARA, BEN, ANNA], rule: "standingsReversed" },
  );
});

Deno.test("proposeOrder puts newcomers first and keeps ties in random order", () => {
  const reverse = <T>(items: readonly T[]) => [...items].reverse();
  const result = proposeOrder({
    players: [ANNA, BEN, CLARA, 4],
    today: "2026-12-05",
    lastGame: null,
    standingPlaces: new Map([[ANNA, 1], [BEN, 1], [CLARA, 3]]),
    hasHistory: true,
  }, reverse);
  assertEquals(result.order, [4, CLARA, BEN, ANNA]);
});

Deno.test("computeStandings adds imported and game points, and skips running games", () => {
  const game = replayGame({ rules, order: [ANNA, BEN, CLARA], visits: finishedVisits });
  const running = replayGame({ rules, order: [ANNA, BEN], visits: play([ANNA, "60"]) });
  const rows = computeStandings({
    playerIds: [ANNA, BEN, CLARA],
    startPoints: new Map([[CLARA, 4]]),
    games: [game, running],
  });
  assertEquals(rows.map((r) => [r.playerId, r.place, r.points, r.games, r.wins]), [
    [CLARA, 1, 6, 1, 0],
    [ANNA, 2, 5, 1, 1],
    [BEN, 3, 3, 1, 0],
  ]);
});

Deno.test("computeStandings shares places between level players", () => {
  const rows = computeStandings({
    playerIds: [ANNA, BEN, CLARA],
    startPoints: new Map([[CLARA, 2]]),
    games: [],
  });
  assertEquals(rows.map((r) => [r.playerId, r.place]), [[CLARA, 1], [ANNA, 2], [BEN, 2]]);
});

Deno.test("computePlayerStats counts visits, checkouts and fields", () => {
  const state = replayGame({ rules, order: [ANNA, BEN, CLARA], visits: finishedVisits });
  const stats = computePlayerStats(ANNA, [{ day: "2026-12-05", rules, state, friendly: false }]);
  assertEquals(stats.games, 1);
  assertEquals(stats.wins, 1);
  assertEquals(stats.gamePoints, 5);
  assertEquals(stats.average, 301 / 6 * 3);
  assertEquals(stats.highestVisit, 180);
  assertEquals([stats.visitsOf100, stats.visitsOf140, stats.visitsOf180], [2, 1, 1]);
  assertEquals(stats.highestCheckout, 121);
  assertEquals(stats.checkoutRanges.find((r) => r.from === 101), {
    from: 101,
    to: 180,
    attempts: 1,
    checkouts: 1,
  });
  assertEquals(stats.dartsWithField, 3);
  assertEquals([...stats.fieldHits], [["T20", 2], ["1", 1]]);
  assertEquals(stats.averageByDay, [{ day: "2026-12-05", average: 301 / 6 * 3 }]);

  const ben = computePlayerStats(BEN, [{ day: "2026-12-05", rules, state, friendly: false }]);
  assertEquals(ben.dartsThrown, 7);
  assertEquals(ben.highestCheckout, 21);
});

Deno.test("computePlayerStats counts a friendly game's darts and wins but no points", () => {
  const state = replayGame({ rules, order: [ANNA, BEN, CLARA], visits: finishedVisits });
  const stats = computePlayerStats(ANNA, [{ day: "2026-12-05", rules, state, friendly: true }]);
  assertEquals([stats.games, stats.wins, stats.gamePoints], [1, 1, 0]);
  assertEquals(stats.average, 301 / 6 * 3);
});

Deno.test("reliableCheckoutLimit stops at the first weak range", () => {
  const range = (from: number, to: number, attempts: number, checkouts: number) => ({
    from,
    to,
    attempts,
    checkouts,
  });
  assertEquals(reliableCheckoutLimit([range(1, 20, 4, 2), range(21, 30, 4, 3), range(31, 40, 2, 2)]), 30);
  assertEquals(reliableCheckoutLimit([range(1, 20, 4, 1), range(21, 30, 4, 4)]), null);
});
