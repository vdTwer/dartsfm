import type { ReplayedGame, TournamentView } from "../tournament.ts";
import { formatAverage, formatCount, formatGameName, formatRules, formatTime } from "./format.ts";
import { Page } from "./layout.tsx";
import { PlayerName } from "./player_name.tsx";

/** The start page: the table, the running game and today's games. */
export function OverviewPage(props: {
  view: TournamentView | null;
  /** The game being played, a friendly one included. */
  openGame: ReplayedGame | null;
  /** Friendly games finished today. */
  friendlyToday: readonly ReplayedGame[];
  names: ReadonlyMap<number, string>;
  today: string;
  timeZone: string;
  warning: string | null;
}) {
  const { view, openGame, names } = props;
  const friendlyButton = !openGame && <a class="button" href="/games/new?friendly=1">Freundschaftsspiel</a>;
  if (!view) {
    return (
      <Page title="Übersicht" section="overview" warning={props.warning}>
        <div class="card">
          <h1>Kein Turnier läuft</h1>
          <p class="muted">
            Lege ein Turnier an. Euren bisherigen Stand könnt ihr dabei als Startpunkte übernehmen.
          </p>
          <div class="row">
            <a class="button primary" href="/tournaments/new">Turnier anlegen</a>
            {friendlyButton}
          </div>
        </div>
        {openGame && <OpenGameCard game={openGame} names={names} />}
        {props.friendlyToday.length > 0 && (
          <TodayCard games={props.friendlyToday} names={names} timeZone={props.timeZone} />
        )}
      </Page>
    );
  }

  const days = new Set(view.games.map((g) => g.stored.day));
  const todays = [
    ...view.games.filter((g) => g.stored.day === props.today && g.state.isFinished),
    ...props.friendlyToday,
  ];
  return (
    <Page title="Übersicht" section="overview" warning={props.warning}>
      <div class="head">
        <div class="stack">
          <span class="eyebrow">
            Laufendes Turnier · {formatCount(view.games.length, "Spiel", "Spiele")} an{" "}
            {formatCount(days.size, "Tag", "Tagen")}
          </span>
          <h1>{view.tournament.name}</h1>
        </div>
        <div class="row">
          {friendlyButton}
          <a class="button primary" href={openGame ? `/games/${openGame.stored.id}` : "/games/new"}>
            {openGame ? "Zum laufenden Spiel" : "Neues Spiel"}
          </a>
        </div>
      </div>
      <div class="split">
        <section class="card flush main">
          <div class="card-head">
            <h2>Tabelle</h2>
            <span class="muted small">Punkte pro Spiel: 5 · 3 · 2 · 1</span>
          </div>
          <div class="scroll">
            <table>
              <thead>
                <tr>
                  <th>Platz</th>
                  <th>Spieler</th>
                  <th class="right">Punkte</th>
                  <th class="right">Siege</th>
                  <th class="right">Spiele</th>
                  <th class="right">Ø 3 Darts</th>
                </tr>
              </thead>
              <tbody>
                {view.standings.map((row) => (
                  <tr>
                    <td>
                      <span class={row.place === 1 ? "badge first" : "badge"}>{row.place}</span>
                    </td>
                    <td>
                      <a href={`/players/${row.playerId}`}>
                        <PlayerName id={row.playerId} name={names.get(row.playerId)} />
                      </a>
                    </td>
                    <td class="right num">{row.points}</td>
                    <td class="right">{row.wins}</td>
                    <td class="right muted">{row.games}</td>
                    <td class="right">{formatAverage(row.average)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <aside class="side stack" style="gap: 24px">
          {openGame && <OpenGameCard game={openGame} names={names} />}
          <TodayCard games={todays} names={names} timeZone={props.timeZone} />
        </aside>
      </div>
    </Page>
  );
}

function OpenGameCard(props: { game: ReplayedGame; names: ReadonlyMap<number, string> }) {
  const { stored, state } = props.game;
  return (
    <section class="card">
      <div class="card-head">
        <h2>{stored.tournamentId === null ? "Laufendes Freundschaftsspiel" : "Laufendes Spiel"}</h2>
        <span class="chip">{formatRules(stored.rules)}</span>
      </div>
      <ul class="list">
        {state.players.map((p) => (
          <li class="row" style="justify-content: space-between; padding: 8px 0">
            <PlayerName id={p.playerId} name={props.names.get(p.playerId)} />
            <span class="num">{p.remaining}</span>
          </li>
        ))}
      </ul>
      <a class="button" href={`/games/${stored.id}`}>Weiterspielen</a>
    </section>
  );
}

/** Games finished today, newest first. */
function TodayCard(
  props: { games: readonly ReplayedGame[]; names: ReadonlyMap<number, string>; timeZone: string },
) {
  const games = [...props.games].sort((a, b) => b.stored.createdAt.localeCompare(a.stored.createdAt));
  return (
    <section class="card">
      <div class="card-head">
        <h2>Heute</h2>
        <a class="small" href="/games">Alle Spiele</a>
      </div>
      {games.length === 0 && <p class="muted">Heute noch kein Spiel beendet.</p>}
      <ul class="list">
        {games.map((g) => (
          <li>
            <a class="list-link" style="padding: 12px 0" href={`/games/${g.stored.id}`}>
              <span class="stack" style="gap: 0">
                <strong>{formatGameName(g.stored)}</strong>
                <span class="muted small">
                  {formatRules(g.stored.rules)} · {formatTime(g.stored.createdAt, props.timeZone)}
                </span>
              </span>
              <span class="small">
                Sieg: <PlayerName id={g.state.placings[0]} name={props.names.get(g.state.placings[0])} />
              </span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
