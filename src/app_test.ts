import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { createApp, ensurePassword } from "./app.tsx";
import { SESSION_COOKIE } from "./auth.ts";
import { Store } from "./store.ts";

// Like behind Caddy: the browser is on HTTPS, the app gets plain HTTP.
const HOST = "darts.test";
const ORIGIN = `https://${HOST}`;
const APP_URL = `http://${HOST}`;
const PASSWORD = "geheim123";
const MINUTE = 60_000;
const START = Date.parse("2026-12-05T18:00:00Z");

/** An app on an in-memory database with a clock the test moves. */
async function setup() {
  const store = new Store(":memory:");
  await ensurePassword(store, PASSWORD);
  let time = START;
  const app = createApp({
    store,
    timeZone: "Europe/Berlin",
    now: () => new Date(time),
    failedLoginDelayMs: 0,
  });
  let cookie = "";

  const request = async (
    path: string,
    init: { form?: Record<string, string | string[]>; json?: unknown } = {},
  ) => {
    const headers = new Headers({ origin: ORIGIN, host: HOST, "x-forwarded-proto": "https", cookie });
    let body: URLSearchParams | string | undefined;
    if (init.json !== undefined) {
      body = JSON.stringify(init.json);
      headers.set("content-type", "application/json");
    } else if (init.form) {
      body = new URLSearchParams();
      for (const [name, value] of Object.entries(init.form)) {
        for (const item of [value].flat()) body.append(name, item);
      }
      headers.set("content-type", "application/x-www-form-urlencoded");
    }
    const response = await app.request(`${APP_URL}${path}`, { method: body ? "POST" : "GET", headers, body });
    const session = response.headers.get("set-cookie")?.match(new RegExp(`${SESSION_COOKIE}=([^;]*)`));
    if (session) cookie = `${SESSION_COOKIE}=${session[1]}`;
    return {
      status: response.status,
      location: response.headers.get("location"),
      setCookie: response.headers.get("set-cookie"),
      html: await response.text(),
    };
  };

  return {
    store,
    request,
    advance: (ms: number) => time += ms,
    forgetCookie: () => cookie = "",
    login: () => request("/login", { form: { password: PASSWORD } }),
  };
}

Deno.test("pages need a session, and the session ends an hour after the last request", async () => {
  const { request, advance, login } = await setup();
  assertEquals((await request("/")).location, "/login");
  assertEquals((await request("/login", { form: { password: "falsch" } })).status, 401);
  const loggedIn = await login();
  assertEquals(loggedIn.location, "/");
  assertStringIncludes(loggedIn.setCookie ?? "", "Secure", "behind HTTPS the cookie is Secure");
  assertEquals((await request("/")).status, 200);

  advance(59 * MINUTE);
  assertEquals((await request("/")).status, 200);
  advance(59 * MINUTE);
  assertEquals((await request("/")).status, 200, "each request extends the session");
  advance(61 * MINUTE);
  assertEquals((await request("/")).location, "/login");
});

Deno.test("form posts from another site are refused", async () => {
  const { store } = await setup();
  const app = createApp({ store, timeZone: "Europe/Berlin", failedLoginDelayMs: 0 });
  const response = await app.request(`${APP_URL}/login`, {
    method: "POST",
    headers: {
      origin: "https://evil.example",
      host: HOST,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: `password=${PASSWORD}`,
  });
  assertEquals(response.status, 403);
});

Deno.test("changing the password signs out other devices", async () => {
  const first = await setup();
  await first.login();
  const other = createApp({ store: first.store, timeZone: "Europe/Berlin", now: () => new Date(START) });
  const otherLogin = await other.request(`${APP_URL}/login`, {
    method: "POST",
    headers: { origin: ORIGIN, host: HOST, "content-type": "application/x-www-form-urlencoded" },
    body: `password=${PASSWORD}`,
  });
  const otherCookie = otherLogin.headers.get("set-cookie")!.split(";")[0];

  const wrong = await first.request("/settings/password", {
    form: { current: "nope", next: "neuespasswort", repeat: "neuespasswort" },
  });
  assertEquals(wrong.status, 400);
  const changed = await first.request("/settings/password", {
    form: { current: PASSWORD, next: "neuespasswort", repeat: "neuespasswort" },
  });
  assertStringIncludes(changed.html, "Passwort geändert");
  assertEquals((await first.request("/")).status, 200, "this device stays signed in");
  const otherPage = await other.request(`${ORIGIN}/`, { headers: { cookie: otherCookie } });
  assertEquals(otherPage.headers.get("location"), "/login");
});

Deno.test("a whole tournament day: players, tournament, game, undo, stats", async () => {
  const { store, request, login } = await setup();
  await login();

  await request("/players", { form: { name: "Anna" } });
  await request("/players", { form: { name: "Ben" } });
  assertEquals((await request("/players", { form: { name: "anna" } })).status, 400, "names are unique");
  const [anna, ben] = store.listPlayers();

  assertEquals((await request("/games/new")).location, "/tournaments/new");
  await request("/tournaments", {
    form: { name: "Winter", [`points-${anna.id}`]: "4", [`points-${ben.id}`]: "" },
  });
  assertEquals(store.getStartPoints(store.activeTournament()!.id), new Map([[anna.id, 4]]));

  // Ben has fewer points, so he throws first.
  const newGame = await request("/games/new");
  assertStringIncludes(newGame.html, "Neuer Tag: Tabelle rückwärts");
  const form = {
    form: "1",
    p: [String(anna.id), String(ben.id)],
    start: "301",
    custom: "1001",
    out: "single",
    order: `${ben.id},${anna.id}`,
    rule: "standingsReversed",
  };
  const created = await request("/games", { form });
  assertEquals(created.location, "/games/1");
  assertEquals((await request("/games/new")).location, "/games/1", "one open game at a time");

  const visit = async (...darts: [segment: number, multiplier: 1 | 2 | 3][]) => {
    for (const [segment, multiplier] of darts) {
      await request("/games/1/darts", { json: { segment, multiplier } });
    }
  };
  await visit([20, 3], [20, 3], [20, 3]); // Ben 121
  await visit([20, 3], [20, 3], [20, 3]); // Anna 121
  await visit([20, 3], [20, 3], [1, 1]); // Ben checks out and Anna is last
  const finished = await request("/games/1");
  assertStringIncludes(finished.html, "Ben gewinnt.");

  await request("/games/1/undo", { form: {} });
  assertStringIncludes((await request("/games/1")).html, 'id="game-state"');
  await visit([1, 1]);
  assertStringIncludes((await request("/games/1")).html, "Ben gewinnt.");

  const overview = await request("/");
  assertStringIncludes(overview.html, "Winter");
  const stats = await request(`/players/${anna.id}`);
  assertStringIncludes(stats.html, "Treffer pro Feld");
  assertStringIncludes(stats.html, "180");

  // The next game the same day reverses the last game: Anna was last, so she starts.
  assertStringIncludes((await request("/games/new")).html, "Letztes Spiel rückwärts");
  assert(store.listGames(1).length === 1);
});

Deno.test("the game screen records and takes back single darts", async () => {
  const { store, request, login, advance } = await setup();
  await login();
  await request("/players", { form: { name: "Anna" } });
  await request("/players", { form: { name: "Ben" } });
  await request("/tournaments", { form: { name: "Winter" } });
  const [anna, ben] = store.listPlayers();
  const order = `${anna.id},${ben.id}`;
  await request("/games", {
    form: {
      form: "1",
      p: [String(anna.id), String(ben.id)],
      start: "other",
      custom: "101",
      out: "double",
      order,
      rule: "manual",
    },
  });
  const throwDart = async (segment: unknown, multiplier: unknown) => {
    advance(1000);
    const response = await request("/games/1/darts", { json: { segment, multiplier } });
    return { status: response.status, body: JSON.parse(response.html) };
  };
  const undo = async () => JSON.parse((await request("/games/1/darts/undo", { form: {} })).html);

  // Two quick taps at once both land in Anna's visit.
  const [, second] = await Promise.all([throwDart(20, 3), throwDart(0, 1)]);
  assertEquals(second.body.currentPlayerId, anna.id, "Anna has a dart left");
  assertEquals(second.body.openDarts, ["T20", "0"]);
  assertEquals(second.body.players[0].remaining, 41, "the score is live");
  assertEquals((await throwDart(0, 3)).status, 400, "no such field: a miss is never a triple");
  assertEquals((await throwDart("20", 1)).status, 400);
  assertEquals((await throwDart(25, 3)).status, 400, "no triple bull");

  // T15 overshoots the 41 left: a bust, and Ben's turn.
  const bust = await throwDart(15, 3);
  assertEquals(bust.body.currentPlayerId, ben.id);
  assertEquals(bust.body.lastVisit, {
    playerId: anna.id,
    kind: "bust",
    points: 0,
    darts: ["T20", "0", "T15"],
  });
  assertEquals(bust.body.players.map((p: { remaining: number }) => p.remaining), [101, 101]);
  assertEquals(
    bust.body.players.map((p: { lastVisit: unknown }) => p.lastVisit),
    [{ kind: "bust", points: 0 }, null],
    "each card shows its player's last visit",
  );

  // Undo goes back across players, one dart at a time.
  const back = await undo();
  assertEquals([back.currentPlayerId, back.openDarts], [anna.id, ["T20", "0"]]);
  assertEquals(back.players[0].lastVisit, null, "an open visit is not the last visit yet");
  await throwDart(0, 1);

  await throwDart(20, 3);
  await throwDart(1, 1);
  await throwDart(20, 2); // Ben checks out with T20 + 1 + D20; Anna is last.
  const finished = await request("/games/1/darts", { json: { segment: 1, multiplier: 1 } });
  assertEquals(finished.status, 409);
  const game = store.getGame(1)!;
  assertEquals(game.visits.length, 2);

  // Every dart is saved with its time, and the export lists each one.
  const darts = store.listAllDarts();
  assertEquals(darts.length, 6);
  assertEquals(darts.every((d) => d.thrownAt !== null), true);
  const csv = await request("/export/darts.csv");
  const lines = csv.html.trim().split("\r\n");
  assertEquals(
    lines[0],
    "tournament,game,day,player,visit,dart,field,segment,multiplier,points,visit_result,visit_points,thrown_at,friendly",
  );
  assertEquals(lines.length, 7);
  assertStringIncludes(lines[1], "Winter,1,2026-12-05,Anna,1,1,T20,20,3,60,scored,60,2026-12-05T18:00:");
  assertStringIncludes(lines[6], "Winter,1,2026-12-05,Ben,2,3,D20,20,2,40,checkout,101,2026-12-05T18:00:");

  // The latest game of a running tournament can be reopened by undo.
  const reopened = await undo();
  assertEquals([reopened.finished, reopened.currentPlayerId, reopened.openDarts], [false, ben.id, [
    "T20",
    "1",
  ]]);
});

Deno.test("a tournament cannot end while a game runs", async () => {
  const { store, request, login } = await setup();
  await login();
  await request("/players", { form: { name: "Anna" } });
  await request("/players", { form: { name: "Ben" } });
  await request("/tournaments", { form: { name: "Winter" } });
  const ids = store.listPlayers().map((p) => String(p.id));
  await request("/games", {
    form: { form: "1", p: ids, start: "501", out: "double", order: ids.join(","), rule: "random" },
  });
  assertEquals((await request("/tournament/end", { form: {} })).status, 409);
  await request("/games/1/abort", { form: {} });
  assertEquals((await request("/tournament/end", { form: {} })).location, "/");
  assertEquals(store.activeTournament(), null);
});

Deno.test("a friendly game plays like any other but counts for no tournament", async () => {
  const { store, request, login, advance } = await setup();
  await login();
  await request("/players", { form: { name: "Anna" } });
  await request("/players", { form: { name: "Ben" } });
  const [anna, ben] = store.listPlayers();
  const ids = [String(anna.id), String(ben.id)];
  const start = (friendly: boolean, order: string[]) =>
    request("/games", {
      form: {
        form: "1",
        p: ids,
        start: "301",
        out: "single",
        order: order.join(","),
        rule: "manual",
        ...(friendly ? { friendly: "1" } : {}),
      },
    });
  const visit = async (gameId: number, ...darts: [segment: number, multiplier: 1 | 2 | 3][]) => {
    for (const [segment, multiplier] of darts) {
      await request(`/games/${gameId}/darts`, { json: { segment, multiplier } });
    }
  };
  /** Anna throws first and wins 301 in two visits; Ben scores 3 per visit. */
  const annaWins = async (gameId: number) => {
    await visit(gameId, [20, 3], [20, 3], [20, 3]);
    await visit(gameId, [1, 1], [1, 1], [1, 1]);
    await visit(gameId, [20, 3], [20, 3], [1, 1]);
  };

  // Without a tournament, a friendly game can still be played.
  assertStringIncludes((await request("/")).html, "/games/new?friendly=1");
  assertStringIncludes((await request("/games/new?friendly=1")).html, "Freundschaftsspiel 1");
  assertEquals((await start(true, ids)).location, "/games/1");
  assertEquals((await request("/games/new?friendly=1")).location, "/games/1", "one open game at a time");
  assertStringIncludes((await request("/games/1")).html, "Freundschaftsspiel 1 · 301");
  await annaWins(1);
  const detail = await request("/games/1");
  assertStringIncludes(detail.html, "Anna gewinnt.");
  assertStringIncludes(detail.html, "1. Platz</span>", "no tournament points");
  assertStringIncludes(detail.html, "/games/new?friendly=1");

  // A tournament starts. The friendly game counts for none of it.
  advance(MINUTE);
  await request("/tournaments", { form: { name: "Winter" } });
  const tournament = store.activeTournament()!;
  assertEquals(store.listGames(tournament.id), []);
  assertStringIncludes((await request("/games/new")).html, "Zufällig", "no history, so the order is random");
  assertEquals((await start(false, [ids[1], ids[0]])).location, "/games/2");
  const game = store.getGame(2)!;
  assertEquals(
    [game.tournamentId, game.number],
    [tournament.id, 1],
    "tournament numbering ignores friendlies",
  );
  await visit(2, [20, 3], [20, 3], [20, 3]);
  await visit(2, [1, 1], [1, 1], [1, 1]);
  await visit(2, [20, 3], [20, 3], [1, 1]); // Ben wins the tournament game.

  // A second friendly game the same day: Anna wins again. The next
  // tournament game still reverses the last tournament game, not the friendly one.
  assertEquals((await start(true, ids)).location, "/games/3");
  assertEquals(store.getGame(3)!.number, 2);
  await annaWins(3);
  assertStringIncludes((await request("/games/new")).html, "Letztes Spiel rückwärts");
  const next = await request("/games/new");
  assert(
    next.html.indexOf(">Anna<") < next.html.indexOf(">Ben<"),
    "Anna lost the tournament game, so she starts",
  );

  // The table holds only the tournament game.
  const overview = await request("/");
  assertStringIncludes(overview.html, "Freundschaftsspiel 2");
  const standing = loadStandings(overview.html);
  assertEquals(standing, [["Ben", "5"], ["Anna", "3"]]);

  // The player page filters time and game kind apart. Friendly game 1 was
  // before the tournament, game 2 during it.
  const played = async (time: string, games: string) =>
    (await request(`/players/${anna.id}?time=${time}&games=${games}&out=all`)).html
      .match(/von (\d+) Spielen/)![1];
  assertEquals(await played("tournament", "tournament"), "1", "the default");
  assertEquals(await played("tournament", "friendly"), "1");
  assertEquals(await played("tournament", "all"), "2");
  assertEquals(await played("all", "tournament"), "1");
  assertEquals(await played("all", "friendly"), "2");
  assertEquals(await played("all", "all"), "3");
  assertEquals(await played("", ""), "1", "without a filter: this tournament's games");

  // History lists friendly games apart; the newest of them can be reopened.
  const history = await request("/games?tournament=friendly");
  assertStringIncludes(history.html, "Freundschaftsspiel 1");
  assertStringIncludes((await request("/games/3")).html, "Letzten Wurf rückgängig");
  assertEquals((await request("/games/1")).html.includes("Letzten Wurf rückgängig"), false);

  // The export flags every friendly dart.
  const csv = (await request("/export/darts.csv")).html.trim().split("\r\n").slice(1);
  assertEquals(csv.filter((line) => line.endsWith(",1")).length, 18, "nine darts in each friendly game");
  assert(csv.filter((line) => line.endsWith(",1")).every((line) => line.startsWith(",")));
});

/** The table on the overview as [name, points] rows. */
function loadStandings(html: string): string[][] {
  return [...html.matchAll(/<a href="\/players\/\d+">([^<]+)<\/a><\/td><td class="right num">(\d+)</g)]
    .map((m) => [m[1], m[2]]);
}
