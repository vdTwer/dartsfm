import type { Player } from "../store.ts";
import { formatAverage, formatCount } from "./format.ts";
import { Page } from "./layout.tsx";
import { PlayerName } from "./player_name.tsx";

/** The player list: add, rename, and switch players on or off. */
export function PlayersPage(props: {
  players: readonly Player[];
  /** Finished games and three-dart average over all tournaments. */
  summaries: ReadonlyMap<number, { games: number; average: number | null }>;
  error?: string;
}) {
  return (
    <Page title="Spieler" section="players" narrow>
      <h1>Spieler</h1>
      {props.error && <p class="notice bad" role="alert">{props.error}</p>}
      <form class="card" method="post" action="/players">
        <div class="row" style="align-items: flex-end">
          <div class="field" style="flex: 1 1 240px">
            <label for="new-player">Neuer Spieler</label>
            <input id="new-player" name="name" type="text" required maxlength={30} placeholder="Name" />
          </div>
          <button class="button primary" type="submit">Hinzufügen</button>
        </div>
      </form>
      <ul class="card flush list">
        {props.players.length === 0 && <li class="list-link muted">Noch keine Spieler.</li>}
        {props.players.map((player) => {
          const summary = props.summaries.get(player.id);
          return (
            <li class="list-link" style={player.active ? undefined : "opacity: 0.6"}>
              <a href={`/players/${player.id}`} class="stack" style="gap: 0; flex: 1 1 200px; color: inherit">
                <strong style="font-size: 18px">
                  <PlayerName id={player.id} name={player.name} />
                </strong>
                <span class="muted small">
                  {summary && summary.games > 0
                    ? `${formatCount(summary.games, "Spiel", "Spiele")} · Ø ${formatAverage(summary.average)}`
                    : "Noch kein Spiel"}
                  {player.active ? "" : " · inaktiv"}
                </span>
              </a>
              <details>
                <summary class="button">Umbenennen</summary>
                <form
                  method="post"
                  action={`/players/${player.id}/rename`}
                  class="row"
                  style="margin-top: 8px"
                >
                  <label class="sr-only" for={`name-${player.id}`}>Neuer Name für {player.name}</label>
                  <input
                    id={`name-${player.id}`}
                    name="name"
                    type="text"
                    value={player.name}
                    required
                    maxlength={30}
                  />
                  <button class="button" type="submit">Speichern</button>
                </form>
              </details>
              <form method="post" action={`/players/${player.id}/active`}>
                <input type="hidden" name="active" value={player.active ? "0" : "1"} />
                <button class="button" type="submit">{player.active ? "Deaktivieren" : "Aktivieren"}</button>
              </form>
            </li>
          );
        })}
      </ul>
      <p class="muted small">
        Inaktive Spieler tauchen bei neuen Spielen nicht auf. Ihre Spiele und Statistik bleiben erhalten.
      </p>
    </Page>
  );
}
