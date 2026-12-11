/**
 * The web app: routes that read requests, call the store and the domain
 * rules, and render pages. All side effects of a request happen here or in
 * the store.
 *
 * @module
 */

import { type Context, Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { csrf } from "hono/csrf";
import { serveStatic } from "hono/deno";
import {
  hashPassword,
  MIN_PASSWORD_LENGTH,
  newSessionToken,
  SESSION_COOKIE,
  SESSION_LIFETIME_MS,
  verifyPassword,
} from "./auth.ts";
import { dart } from "./domain/darts.ts";
import { dartsCsv } from "./domain/export.ts";
import { type OrderRule, proposeOrder, randomShuffle } from "./domain/order.ts";
import { gameSnapshot } from "./domain/snapshot.ts";
import { computeStandings } from "./domain/standings.ts";
import { computePlayerStats } from "./domain/stats.ts";
import type { Player, Store, Tournament } from "./store.ts";
import { dayIn, loadTournament, replay, type ReplayedGame, type TournamentView } from "./tournament.ts";
import { GamePage } from "./views/game.tsx";
import { GameDetailPage } from "./views/game_detail.tsx";
import { HistoryPage } from "./views/history.tsx";
import { Page } from "./views/layout.tsx";
import { LoginPage } from "./views/login.tsx";
import { type NewGameChoices, NewGamePage } from "./views/new_game.tsx";
import { OverviewPage } from "./views/overview.tsx";
import { PlayerPage, type StatsFilter } from "./views/player.tsx";
import { PlayersPage } from "./views/players.tsx";
import { SettingsPage } from "./views/settings.tsx";
import { TournamentFormPage } from "./views/tournament.tsx";

/** The password used when none is configured. The app nags until it is changed. */
export const DEFAULT_PASSWORD = "darts";

const PASSWORD_HASH = "password_hash";
const PASSWORD_IS_DEFAULT = "password_is_default";
const MAX_NAME_LENGTH = 30;
const ORDER_RULES: readonly OrderRule[] = ["random", "lastGameReversed", "standingsReversed", "manual"];

export interface AppOptions {
  readonly store: Store;
  /** IANA time zone that decides when a new playing day starts, e.g. `Europe/Berlin`. */
  readonly timeZone: string;
  /** The clock. Injected for tests. */
  readonly now?: () => Date;
  /** Wait after a wrong password, in milliseconds. */
  readonly failedLoginDelayMs?: number;
}

/**
 * Sets the first password if none is stored yet.
 *
 * @param initial From the environment; without it the password is
 *   {@linkcode DEFAULT_PASSWORD} and every page asks to change it.
 */
export async function ensurePassword(store: Store, initial: string | undefined): Promise<void> {
  if (store.getSetting(PASSWORD_HASH) !== null) return;
  store.setSetting(PASSWORD_HASH, await hashPassword(initial || DEFAULT_PASSWORD));
  store.setSetting(PASSWORD_IS_DEFAULT, initial ? "0" : "1");
}

/** Builds the app. The store must have a password (see {@linkcode ensurePassword}). */
export function createApp(options: AppOptions): Hono<{ Variables: { session: string } }> {
  const { store, timeZone } = options;
  const now = options.now ?? (() => new Date());
  const failedLoginDelayMs = options.failedLoginDelayMs ?? 1000;
  const app = new Hono<{ Variables: { session: string } }>();

  const passwordWarning = () =>
    store.getSetting(PASSWORD_IS_DEFAULT) === "1"
      ? `Das Passwort ist noch das voreingestellte „${DEFAULT_PASSWORD}“. Bitte ändere es.`
      : null;
  const names = () => new Map(store.listPlayers().map((p) => [p.id, p.name]));
  const today = () => dayIn(now(), timeZone);

  app.use("/static/*", serveStatic({ root: "./" }));
  // Form posts must come from this site. Behind Caddy the app itself speaks
  // plain HTTP, so compare hosts, not full origins with their scheme.
  app.use(
    csrf({ origin: (origin, c) => URL.canParse(origin) && new URL(origin).host === c.req.header("host") }),
  );

  // Every page but the login needs a live session. Each request moves the
  // session's end to one hour from now.
  app.use(async (c, next) => {
    if (c.req.path === "/login") return next();
    const token = getCookie(c, SESSION_COOKIE);
    const time = now().getTime();
    const expiry = token ? store.getSessionExpiry(token) : null;
    if (!token || expiry === null || expiry <= time) return c.redirect("/login", 303);
    store.saveSession(token, time + SESSION_LIFETIME_MS);
    setSessionCookie(c, token);
    c.set("session", token);
    await next();
  });

  // Login

  app.get("/login", (c) => c.html(<LoginPage />));

  app.post("/login", async (c) => {
    const body = await c.req.parseBody();
    const hash = store.getSetting(PASSWORD_HASH) ?? "";
    if (!(await verifyPassword(text(body.password), hash))) {
      await new Promise((resolve) => setTimeout(resolve, failedLoginDelayMs));
      return c.html(<LoginPage error="Das Passwort stimmt nicht." />, 401);
    }
    const token = newSessionToken();
    store.deleteExpiredSessions(now().getTime());
    store.saveSession(token, now().getTime() + SESSION_LIFETIME_MS);
    setSessionCookie(c, token);
    return c.redirect("/", 303);
  });

  app.post("/logout", (c) => {
    store.deleteSession(c.get("session"));
    deleteCookie(c, SESSION_COOKIE, { path: "/" });
    return c.redirect("/login", 303);
  });

  // Overview and tournaments

  app.get("/", (c) => {
    const tournament = store.activeTournament();
    const view = tournament ? loadTournament(store, tournament, store.listPlayers()) : null;
    const friendlyToday = store.listFriendlyGames().map(replay)
      .filter((g) => g.stored.day === today() && g.state.isFinished);
    return c.html(
      <OverviewPage
        view={view}
        openGame={openGame()}
        friendlyToday={friendlyToday}
        names={names()}
        today={today()}
        timeZone={timeZone}
        warning={passwordWarning()}
      />,
    );
  });

  app.get("/tournaments/new", (c) => {
    if (store.activeTournament()) return c.redirect("/tournament", 303);
    const players = store.listPlayers().filter((p) => p.active);
    return c.html(<TournamentFormPage mode="new" name="" players={players} startPoints={new Map()} />);
  });

  app.post("/tournaments", async (c) => {
    if (store.activeTournament()) return c.redirect("/tournament", 303);
    const body = await c.req.parseBody();
    const players = store.listPlayers().filter((p) => p.active);
    const form = readTournamentForm(body, players);
    if (typeof form === "string") {
      return c.html(
        <TournamentFormPage
          mode="new"
          name={text(body.name)}
          players={players}
          startPoints={new Map()}
          error={form}
        />,
        400,
      );
    }
    const id = store.createTournament(form.name, now().toISOString());
    store.setStartPoints(id, form.startPoints);
    return c.redirect("/", 303);
  });

  app.get("/tournament", (c) => {
    const tournament = store.activeTournament();
    if (!tournament) return c.redirect("/tournaments/new", 303);
    const players = tournamentPlayers(store, tournament);
    return c.html(
      <TournamentFormPage
        mode="edit"
        name={tournament.name}
        players={players}
        startPoints={store.getStartPoints(tournament.id)}
      />,
    );
  });

  app.post("/tournament", async (c) => {
    const tournament = store.activeTournament();
    if (!tournament) return c.redirect("/tournaments/new", 303);
    const body = await c.req.parseBody();
    const players = tournamentPlayers(store, tournament);
    const form = readTournamentForm(body, players);
    if (typeof form === "string") {
      return c.html(
        <TournamentFormPage
          mode="edit"
          name={text(body.name)}
          players={players}
          startPoints={store.getStartPoints(tournament.id)}
          error={form}
        />,
        400,
      );
    }
    store.renameTournament(tournament.id, form.name);
    store.setStartPoints(tournament.id, form.startPoints);
    return c.redirect("/", 303);
  });

  app.post("/tournament/end", (c) => {
    const tournament = store.activeTournament();
    if (!tournament) return c.redirect("/settings", 303);
    const view = loadTournament(store, tournament, store.listPlayers());
    if (view.openGame) {
      return renderSettings(c, { kind: "bad", text: "Erst das laufende Spiel beenden oder abbrechen." }, 409);
    }
    store.endTournament(tournament.id, now().toISOString());
    return c.redirect("/", 303);
  });

  // Games

  app.get("/games/new", (c) => {
    const kind = newGameKind(c.req.query("friendly") === "1");
    if (!kind) return c.redirect("/tournaments/new", 303);
    const open = openGame();
    if (open) return c.redirect(`/games/${open.stored.id}`, 303);
    const players = store.listPlayers().filter((p) => p.active);
    const form = readNewGameForm({
      get: (name) => c.req.query(name) ?? "",
      getAll: (name) => c.req.queries(name) ?? [],
      players,
      propose: kind.propose,
    });
    return c.html(<NewGamePage title={kind.title} players={players} choices={form.choices} />);
  });

  app.post("/games", async (c) => {
    const body = await c.req.parseBody({ all: true });
    const kind = newGameKind(text(body.friendly) === "1");
    if (!kind) return c.redirect("/tournaments/new", 303);
    const open = openGame();
    if (open) return c.redirect(`/games/${open.stored.id}`, 303);
    const players = store.listPlayers().filter((p) => p.active);
    const { choices, orderWasKept } = readNewGameForm({
      get: (name) => text(body[name]),
      getAll: (name) => list(body[name]),
      players,
      propose: kind.propose,
    });
    const startScore = choices.start === "other" ? choices.custom : Number(choices.start);

    let error: string | null = null;
    if (choices.order.length < 2) error = "Für ein Spiel braucht es mindestens zwei Spieler.";
    else if (!orderWasKept) error = "Die Spieler haben sich geändert. Bitte die neue Reihenfolge prüfen.";
    else if (!Number.isInteger(startScore) || startScore < 2 || startScore > 9999) {
      error = "Die Startpunktzahl muss eine ganze Zahl zwischen 2 und 9999 sein.";
    }
    if (error) {
      return c.html(
        <NewGamePage title={kind.title} players={players} choices={choices} error={error} />,
        400,
      );
    }

    const id = store.createGame({
      tournamentId: kind.tournamentId,
      day: today(),
      rules: { startScore, doubleOut: choices.doubleOut },
      order: choices.order,
      orderRule: choices.rule,
      createdAt: now().toISOString(),
    });
    return c.redirect(`/games/${id}`, 303);
  });

  app.get("/games", (c) => {
    const tournaments = store.listTournaments();
    const friendly = store.listFriendlyGames();
    const requested = c.req.query("tournament");
    const selected = requested === "friendly" && friendly.length > 0
      ? "friendly"
      : tournaments.find((t) => t.id === Number(requested)) ?? store.activeTournament() ??
        tournaments.at(0) ?? (friendly.length > 0 ? "friendly" : null);
    const games = selected === "friendly"
      ? friendly.map(replay)
      : selected
      ? store.listGames(selected.id).map(replay)
      : [];
    return c.html(
      <HistoryPage
        tournaments={tournaments}
        hasFriendly={friendly.length > 0}
        selected={selected}
        games={games}
        names={names()}
        timeZone={timeZone}
      />,
    );
  });

  app.get("/games/:id", (c) => {
    const game = findGame(c.req.param("id"));
    if (!game) return c.notFound();
    if (!game.state.isFinished) {
      return c.html(<GamePage game={game.stored} snapshot={gameSnapshot(game, names())} />);
    }
    return c.html(<GameDetailPage game={game} names={names()} mayReopen={mayReopen(game)} />);
  });

  // Requests that change a game read the body before the game: from reading
  // the game to saving there is no await, so two quick taps cannot both act
  // on the same old state.

  app.post("/games/:id/undo", (c) => {
    const game = findGame(c.req.param("id"));
    if (!game) return c.notFound();
    if (mayUndo(game)) store.deleteLastDart(game.stored.id);
    return c.redirect(`/games/${game.stored.id}`, 303);
  });

  // The game screen's API. Each answers with the game's new GameSnapshot, or
  // with {"error": "German message"}.

  /** Records one dart, JSON body {"segment": 0 to 20 or 25, "multiplier": 1 to 3}. */
  app.post("/games/:id/darts", async (c) => {
    const body: unknown = await c.req.json().catch(() => null);
    const game = findGame(c.req.param("id"));
    if (!game) return c.json({ error: "Dieses Spiel gibt es nicht." }, 404);
    if (game.state.isFinished) return c.json({ error: "Das Spiel ist schon vorbei." }, 409);
    const { segment, multiplier } = (body ?? {}) as Record<string, unknown>;
    const thrown = typeof segment === "number" && (multiplier === 1 || multiplier === 2 || multiplier === 3)
      ? dart(segment, multiplier)
      : null;
    if (!thrown) return c.json({ error: "Dieses Feld gibt es nicht." }, 400);

    store.addDart(game.stored.id, {
      playerId: game.state.currentPlayerId!,
      dart: thrown,
      thrownAt: now().toISOString(),
      newVisit: game.state.openVisit === null,
    });
    return c.json(gameSnapshot(findGame(c.req.param("id"))!, names()));
  });

  /** Takes back the last dart, also across visits and players. */
  app.post("/games/:id/darts/undo", (c) => {
    const game = findGame(c.req.param("id"));
    if (!game) return c.json({ error: "Dieses Spiel gibt es nicht." }, 404);
    if (!mayUndo(game)) return c.json({ error: "Dieses Spiel kann nicht mehr geändert werden." }, 409);
    store.deleteLastDart(game.stored.id);
    return c.json(gameSnapshot(findGame(c.req.param("id"))!, names()));
  });

  app.get("/export/darts.csv", (c) => {
    const tournaments = new Map(store.listTournaments().map((t) => [t.id, t.name]));
    const times = new Map(
      store.listAllDarts().map((d) => [`${d.gameId}/${d.visitSeq}/${d.position}`, d.thrownAt]),
    );
    const games = store.listAllGames().map(replay).map(({ stored, state }) => ({
      id: stored.id,
      tournament: stored.tournamentId === null ? "" : tournaments.get(stored.tournamentId) ?? "?",
      friendly: stored.tournamentId === null,
      number: stored.number,
      day: stored.day,
      state,
    }));
    const csv = dartsCsv(
      games,
      names(),
      (game, visit, position) => times.get(`${game}/${visit}/${position}`) ?? null,
    );
    return c.body(csv, 200, {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="darts-${today()}.csv"`,
    });
  });

  app.post("/games/:id/abort", (c) => {
    const game = findGame(c.req.param("id"));
    if (!game) return c.notFound();
    if (game.state.isFinished) return c.redirect(`/games/${game.stored.id}`, 303);
    store.deleteGame(game.stored.id);
    return c.redirect("/", 303);
  });

  // Players

  app.get("/players", (c) => c.html(renderPlayers()));

  app.post("/players", async (c) => {
    const body = await c.req.parseBody();
    const name = text(body.name).trim();
    const error = nameError(name, store.listPlayers(), null);
    if (error) return c.html(renderPlayers(error), 400);
    store.addPlayer(name);
    return c.redirect("/players", 303);
  });

  app.post("/players/:id/rename", async (c) => {
    const player = findPlayer(c.req.param("id"));
    if (!player) return c.notFound();
    const name = text((await c.req.parseBody()).name).trim();
    const error = nameError(name, store.listPlayers(), player.id);
    if (error) return c.html(renderPlayers(error), 400);
    store.renamePlayer(player.id, name);
    return c.redirect("/players", 303);
  });

  app.post("/players/:id/active", async (c) => {
    const player = findPlayer(c.req.param("id"));
    if (!player) return c.notFound();
    store.setPlayerActive(player.id, text((await c.req.parseBody()).active) === "1");
    return c.redirect("/players", 303);
  });

  app.get("/players/:id", (c) => {
    const player = findPlayer(c.req.param("id"));
    if (!player) return c.notFound();
    const query = (name: string) => c.req.query(name) ?? "";
    const filter: StatsFilter = {
      time: query("time") === "all" ? "all" : "tournament",
      games: query("games") === "all" ? "all" : query("games") === "friendly" ? "friendly" : "tournament",
      out: query("out") === "single" ? "single" : query("out") === "double" ? "double" : "all",
    };
    const running = store.activeTournament();
    const shown = running ?? store.listTournaments().at(0) ?? null;
    const games = store.listAllGames()
      .filter((g) => {
        const friendly = g.tournamentId === null;
        if (filter.games === "tournament" && friendly || filter.games === "friendly" && !friendly) {
          return false;
        }
        if (filter.time === "all") return true;
        if (!shown) return false;
        // During the tournament: its own games, and friendly games started while it ran.
        return friendly
          ? g.createdAt >= shown.startedAt && (shown.endedAt === null || g.createdAt <= shown.endedAt)
          : g.tournamentId === shown.id;
      })
      .filter((g) => filter.out === "all" || g.rules.doubleOut === (filter.out === "double"))
      .map(replay)
      .map((g) => ({
        day: g.stored.day,
        rules: g.stored.rules,
        state: g.state,
        friendly: g.stored.tournamentId === null,
      }));
    const view = running ? loadTournament(store, running, store.listPlayers()) : null;
    const row = view?.standings.find((r) => r.playerId === player.id);
    return c.html(
      <PlayerPage
        player={player}
        stats={computePlayerStats(player.id, games)}
        filter={filter}
        standing={row && running ? { row, tournamentName: running.name } : null}
      />,
    );
  });

  // Settings

  app.get("/settings", (c) => renderSettings(c));

  app.post("/settings/password", async (c) => {
    const body = await c.req.parseBody();
    const next = text(body.next);
    if (!(await verifyPassword(text(body.current), store.getSetting(PASSWORD_HASH) ?? ""))) {
      return renderSettings(c, { kind: "bad", text: "Das aktuelle Passwort stimmt nicht." }, 400);
    }
    if (next.length < MIN_PASSWORD_LENGTH) {
      return renderSettings(
        c,
        { kind: "bad", text: `Das neue Passwort braucht mindestens ${MIN_PASSWORD_LENGTH} Zeichen.` },
        400,
      );
    }
    if (next !== text(body.repeat)) {
      return renderSettings(c, { kind: "bad", text: "Die beiden neuen Passwörter sind verschieden." }, 400);
    }
    store.setSetting(PASSWORD_HASH, await hashPassword(next));
    store.setSetting(PASSWORD_IS_DEFAULT, "0");
    store.deleteOtherSessions(c.get("session"));
    return renderSettings(c, {
      kind: "good",
      text: "Passwort geändert. Alle anderen Geräte sind abgemeldet.",
    });
  });

  app.notFound((c) =>
    c.html(
      <Page title="Nicht gefunden">
        <h1>Nicht gefunden</h1>
        <a href="/">Zur Übersicht</a>
      </Page>,
      404,
    )
  );

  return app;

  // Helpers that need the store or the clock.

  function findGame(param: string): ReplayedGame | null {
    const stored = store.getGame(Number(param));
    return stored ? replay(stored) : null;
  }

  function findPlayer(param: string): Player | null {
    return store.listPlayers().find((p) => p.id === Number(param)) ?? null;
  }

  /**
   * The game being played, if any. At most one game is open at a time,
   * friendly games included: a new game waits until the open one ends, and
   * only a game started after the last finished one may be reopened.
   */
  function openGame(): ReplayedGame | null {
    const running = store.activeTournament();
    const candidates = [...(running ? store.listGames(running.id) : []), ...store.listFriendlyGames()];
    return candidates.map(replay).find((g) => !g.state.isFinished) ?? null;
  }

  /** A running game can always be undone; a finished one only while it may be reopened. */
  function mayUndo(game: ReplayedGame): boolean {
    return !game.state.isFinished || mayReopen(game);
  }

  /**
   * Whether undo may reopen a finished game: while no other game is open,
   * and it is the newest game of the running tournament (so no later game's
   * order depends on it) or the newest friendly game.
   */
  function mayReopen(game: ReplayedGame): boolean {
    const { id, tournamentId } = game.stored;
    const running = store.activeTournament();
    const series = tournamentId === null
      ? store.listFriendlyGames()
      : running?.id === tournamentId
      ? store.listGames(running.id)
      : [];
    return game.state.isFinished && series.at(-1)?.id === id && openGame() === null;
  }

  /**
   * What a new game counts for: the running tournament, or nothing for a
   * friendly game. `null` when a tournament game is asked for and none runs.
   */
  function newGameKind(friendly: boolean): {
    tournamentId: number | null;
    title: string;
    propose: (selected: number[]) => { order: number[]; rule: OrderRule };
  } | null {
    if (friendly) {
      return {
        tournamentId: null,
        title: `Freundschaftsspiel ${store.listFriendlyGames().length + 1}`,
        propose: (selected) => ({ order: randomShuffle(selected), rule: "random" }),
      };
    }
    const tournament = store.activeTournament();
    if (!tournament) return null;
    const view = loadTournament(store, tournament, store.listPlayers());
    return {
      tournamentId: tournament.id,
      title: `${tournament.name} · Spiel ${view.games.length + 1}`,
      propose: (selected) => proposeFor(view, selected, today()),
    };
  }

  function renderPlayers(error?: string) {
    const players = store.listPlayers();
    const rows = computeStandings({
      playerIds: players.map((p) => p.id),
      startPoints: new Map(),
      games: store.listAllGames().map((g) => replay(g).state),
    });
    const summaries = new Map(rows.map((r) => [r.playerId, { games: r.games, average: r.average }]));
    return <PlayersPage players={players} summaries={summaries} error={error} />;
  }

  function renderSettings(
    c: Context,
    message?: { kind: "good" | "bad"; text: string },
    status: 200 | 400 | 409 = 200,
  ) {
    const tournament = store.activeTournament();
    const active = tournament ? { tournament, games: store.listGames(tournament.id).length } : null;
    const archive = store.listTournaments().filter((t) => t.endedAt !== null);
    return c.html(
      <SettingsPage
        active={active}
        archive={archive}
        message={message}
        warning={passwordWarning()}
        timeZone={timeZone}
      />,
      status,
    );
  }
}

function setSessionCookie(c: Context, token: string): void {
  const https = c.req.header("x-forwarded-proto") === "https" || new URL(c.req.url).protocol === "https:";
  setCookie(c, SESSION_COOKIE, token, {
    path: "/",
    httpOnly: true,
    sameSite: "Lax",
    secure: https,
    maxAge: SESSION_LIFETIME_MS / 1000,
  });
}

/**
 * Reads the new-game form from query or body fields.
 *
 * Without the `form` field (first visit) every active player is selected.
 * The order sent along is kept when it holds exactly the selected players;
 * otherwise the rules propose a new one and `orderWasKept` is false.
 */
function readNewGameForm(input: {
  get: (name: string) => string;
  getAll: (name: string) => string[];
  players: readonly Player[];
  propose: (selected: number[]) => { order: number[]; rule: OrderRule };
}): { choices: NewGameChoices; orderWasKept: boolean } {
  const { get, players } = input;
  const known = new Set(players.map((p) => p.id));
  const selected = get("form") ? new Set(input.getAll("p").map(Number).filter((id) => known.has(id))) : known;
  const sentOrder = get("order").split(",").filter(Boolean).map(Number);
  const sentRule = ORDER_RULES.find((rule) => rule === get("rule"));
  const orderWasKept = sentRule !== undefined && sameMembers(sentOrder, selected);
  const { order, rule } = orderWasKept ? { order: sentOrder, rule: sentRule } : input.propose([...selected]);
  const start = get("start");
  return {
    choices: {
      selected,
      start: start === "501" || start === "other" ? start : "301",
      custom: get("custom") === "" ? 1001 : Number(get("custom")),
      doubleOut: get("out") === "double",
      friendly: get("friendly") === "1",
      order,
      rule,
    },
    orderWasKept,
  };
}

/** The throw order the rules propose for these players. */
function proposeFor(view: TournamentView, players: number[], today: string) {
  const finished = view.games.filter((g) => g.state.isFinished);
  const last = finished.at(-1);
  return proposeOrder({
    players,
    today,
    lastGame: last ? { day: last.stored.day, placings: last.state.placings } : null,
    standingPlaces: new Map(view.standings.map((row) => [row.playerId, row.place])),
    hasHistory: finished.length > 0 || [...view.startPoints.values()].some((points) => points !== 0),
  }, randomShuffle);
}

/** Players listed on the tournament form: active ones and anyone with imported points. */
function tournamentPlayers(store: Store, tournament: Tournament): Player[] {
  const points = store.getStartPoints(tournament.id);
  return store.listPlayers().filter((p) => p.active || points.has(p.id));
}

/** Reads the tournament form, or returns a German error. */
function readTournamentForm(
  body: Record<string, unknown>,
  players: readonly Player[],
): { name: string; startPoints: Map<number, number> } | string {
  const name = text(body.name).trim();
  if (name === "" || name.length > 60) return "Bitte einen Namen mit höchstens 60 Zeichen angeben.";
  const startPoints = new Map<number, number>();
  for (const player of players) {
    const raw = text(body[`points-${player.id}`]).trim();
    const points = raw === "" ? 0 : Number(raw);
    if (!Number.isInteger(points)) return `Startpunkte für ${player.name} müssen eine ganze Zahl sein.`;
    startPoints.set(player.id, points);
  }
  return { name, startPoints };
}

/** Why a player name is not allowed, or `null`. */
function nameError(name: string, players: readonly Player[], ownId: number | null): string | null {
  if (name === "" || name.length > MAX_NAME_LENGTH) return `Namen haben 1 bis ${MAX_NAME_LENGTH} Zeichen.`;
  const taken = players.some((p) => p.id !== ownId && p.name.toLowerCase() === name.toLowerCase());
  return taken ? `„${name}“ gibt es schon.` : null;
}

/** Whether `order` holds exactly the members of `set`, each once. */
function sameMembers(order: readonly number[], set: ReadonlySet<number>): boolean {
  return order.length === set.size && new Set(order).size === order.length &&
    order.every((id) => set.has(id));
}

/** A form field as a string; missing fields and files read as "". */
function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** A form field that may repeat, as a list of strings. */
function list(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === "string");
  return typeof value === "string" ? [value] : [];
}
