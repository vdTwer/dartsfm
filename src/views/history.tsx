import type { Tournament } from "../store.ts";
import type { ReplayedGame } from "../tournament.ts";
import { formatCount, formatDay, formatGameName, formatRules, formatTime } from "./format.ts";
import { Page } from "./layout.tsx";
import { PlayerName } from "./player_name.tsx";

/** Every game of a tournament, or every friendly game, newest day first. */
export function HistoryPage(props: {
  tournaments: readonly Tournament[];
  hasFriendly: boolean;
  selected: Tournament | "friendly" | null;
  games: readonly ReplayedGame[];
  names: ReadonlyMap<number, string>;
  timeZone: string;
}) {
  const days = new Map<string, ReplayedGame[]>();
  for (const game of [...props.games].reverse()) {
    days.set(game.stored.day, [...(days.get(game.stored.day) ?? []), game]);
  }

  return (
    <Page title="Verlauf" section="history" narrow>
      <div class="head">
        <h1>Verlauf</h1>
        {props.selected !== null && (
          <form method="get" action="/games" class="field">
            <label for="tournament">Turnier</label>
            <select id="tournament" name="tournament" onchange="this.form.requestSubmit()">
              {props.tournaments.map((t) => (
                <option
                  value={String(t.id)}
                  selected={props.selected !== "friendly" && t.id === props.selected?.id}
                >
                  {t.name}
                </option>
              ))}
              {props.hasFriendly && (
                <option value="friendly" selected={props.selected === "friendly"}>Freundschaftsspiele</option>
              )}
            </select>
            <noscript>
              <button class="button" type="submit">Anzeigen</button>
            </noscript>
          </form>
        )}
      </div>
      {days.size === 0 && <p class="muted">Noch keine Spiele.</p>}
      {[...days].map(([day, games]) => (
        <section class="stack">
          <div class="card-head">
            <h2>{formatDay(day)}</h2>
            <span class="muted small">{formatCount(games.length, "Spiel", "Spiele")}</span>
          </div>
          <ul class="card flush list">
            {games.map((game) => (
              <li>
                <a class="list-link" href={`/games/${game.stored.id}`}>
                  <span class="stack" style="gap: 0; min-width: 160px">
                    <strong>{formatGameName(game.stored)}</strong>
                    <span class="muted small">
                      {formatRules(game.stored.rules)} · {formatTime(game.stored.createdAt, props.timeZone)}
                    </span>
                  </span>
                  <span class="choices" style="flex: 1">
                    {game.state.isFinished
                      ? game.state.placings.map((id, index) => (
                        <span class={index === 0 ? "chip first" : "chip"}>
                          {index + 1}. <PlayerName id={id} name={props.names.get(id)} />
                        </span>
                      ))
                      : <span class="chip warn">Läuft</span>}
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </Page>
  );
}
