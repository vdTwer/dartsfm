import type { Player } from "../store.ts";
import { Page } from "./layout.tsx";
import { PlayerName } from "./player_name.tsx";

/**
 * Form to start a tournament, or to rename the running one and change its
 * imported points.
 */
export function TournamentFormPage(props: {
  mode: "new" | "edit";
  name: string;
  players: readonly Player[];
  startPoints: ReadonlyMap<number, number>;
  error?: string;
}) {
  const isNew = props.mode === "new";
  return (
    <Page title={isNew ? "Neues Turnier" : "Turnier bearbeiten"} section="settings" narrow>
      <div class="stack">
        <a class="small" href="/settings">← Einstellungen</a>
        <h1>{isNew ? "Neues Turnier" : "Turnier bearbeiten"}</h1>
        <p class="muted">
          Startpunkte übernehmen euren bisherigen Stand. Sie zählen für die Tabelle, aber nicht für die
          Statistik, weil es zu ihnen keine Würfe gibt.
        </p>
      </div>
      {props.error && <p class="notice bad" role="alert">{props.error}</p>}
      <form class="card" method="post" action={isNew ? "/tournaments" : "/tournament"}>
        <div class="field">
          <label for="name">Name</label>
          <input id="name" name="name" type="text" value={props.name} required maxlength={60} />
        </div>
        <fieldset>
          <legend>Startpunkte</legend>
          {props.players.length === 0 && (
            <p class="muted">
              Noch keine Spieler. <a href="/players">Spieler anlegen</a>
            </p>
          )}
          {props.players.map((player) => (
            <div class="row" style="justify-content: space-between">
              <label for={`points-${player.id}`}>
                <PlayerName id={player.id} name={player.name} />
              </label>
              <input
                id={`points-${player.id}`}
                name={`points-${player.id}`}
                type="number"
                step="1"
                value={String(props.startPoints.get(player.id) ?? 0)}
              />
            </div>
          ))}
        </fieldset>
        <div class="row" style="justify-content: flex-end">
          <a class="button" href="/settings">Abbrechen</a>
          <button class="button primary" type="submit">{isNew ? "Turnier starten" : "Speichern"}</button>
        </div>
      </form>
    </Page>
  );
}
