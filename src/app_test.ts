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

  const request = async (path: string, init: { form?: Record<string, string | string[]> } = {}) => {
    const headers = new Headers({ origin: ORIGIN, host: HOST, "x-forwarded-proto": "https", cookie });
    let body: URLSearchParams | undefined;
    if (init.form) {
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

  const visit = (input: string, extra: Record<string, string> = {}) =>
    request("/games/1/visits", { form: { input, dartsUsed: "3", endsOnDouble: "0", ...extra } });
  assertEquals((await visit("179")).status, 400);
  await visit("180"); // Ben 121
  await visit("T20+T20+T20"); // Anna 121
  assertEquals((await visit("121", { dartsUsed: "1" })).status, 400, "121 needs more than one dart");
  await visit("121", { dartsUsed: "3" }); // Ben checks out and Anna is last
  const finished = await request("/games/1");
  assertStringIncludes(finished.html, "Ben gewinnt.");

  await request("/games/1/undo", { form: {} });
  assertStringIncludes((await request("/games/1")).html, "Aufnahme von");
  await visit("T20+T20+1");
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
