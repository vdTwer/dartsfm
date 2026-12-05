import type { TournamentView } from "../tournament.ts";
import { formatAverage, formatCount, formatRules, formatTime } from "./format.ts";
import { Page } from "./layout.tsx";

/** The start page: the table, the running game and today's games. */
export function OverviewPage(props: {
  view: TournamentView | null;
  names: ReadonlyMap<number, string>;
  today: string;
  timeZone: string;
  warning: string | null;
}) {
  const { view, names } = props;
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
          </div>
        </div>
      </Page>
    );
  }

  const days = new Set(view.games.map((g) => g.stored.day));
  const todays = view.games.filter((g) => g.stored.day === props.today && g.state.isFinished).reverse();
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
        <a class="button primary" href={view.openGame ? `/games/${view.openGame.stored.id}` : "/games/new"}>
          {view.openGame ? "Zum laufenden Spiel" : "Neues Spiel"}
        </a>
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
                      <a href={`/players/${row.playerId}`}>{names.get(row.playerId)}</a>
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
          {view.openGame && (
            <section class="card">
              <div class="card-head">
                <h2>Laufendes Spiel</h2>
                <span class="chip">{formatRules(view.openGame.stored.rules)}</span>
              </div>
              <ul class="list">
                {view.openGame.state.players.map((p) => (
                  <li class="row" style="justify-content: space-between; padding: 8px 0">
                    <span>{names.get(p.playerId)}</span>
                    <span class="num">{p.remaining}</span>
                  </li>
                ))}
              </ul>
              <a class="button" href={`/games/${view.openGame.stored.id}`}>Weiterspielen</a>
            </section>
          )}
          <section class="card">
            <div class="card-head">
              <h2>Heute</h2>
              <a class="small" href="/games">Alle Spiele</a>
            </div>
            {todays.length === 0 && <p class="muted">Heute noch kein Spiel beendet.</p>}
            <ul class="list">
              {todays.map((g) => (
                <li>
                  <a class="list-link" style="padding: 12px 0" href={`/games/${g.stored.id}`}>
                    <span class="stack" style="gap: 0">
                      <strong>Spiel {g.stored.number}</strong>
                      <span class="muted small">
                        {formatRules(g.stored.rules)} · {formatTime(g.stored.createdAt, props.timeZone)}
                      </span>
                    </span>
                    <span class="small">Sieg: {names.get(g.state.placings[0])}</span>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
    </Page>
  );
}
