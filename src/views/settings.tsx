import { MIN_PASSWORD_LENGTH } from "../auth.ts";
import type { Tournament } from "../store.ts";
import { formatCount, formatDate } from "./format.ts";
import { Page } from "./layout.tsx";

/** Tournament, password and sign-out. */
export function SettingsPage(props: {
  active: { tournament: Tournament; games: number } | null;
  archive: readonly Tournament[];
  message?: { kind: "good" | "bad"; text: string };
  warning: string | null;
  timeZone: string;
}) {
  return (
    <Page title="Einstellungen" section="settings" narrow warning={props.warning}>
      <h1>Einstellungen</h1>
      {props.message && <p class={`notice ${props.message.kind}`} role="status">{props.message.text}</p>}

      <section class="card">
        <div class="stack" style="gap: 4px">
          <h2>Turnier</h2>
          {props.active && (
            <span class="muted small">
              {props.active.tournament.name} · seit{" "}
              {formatDate(props.active.tournament.startedAt, props.timeZone)} ·{" "}
              {formatCount(props.active.games, "Spiel", "Spiele")}
            </span>
          )}
        </div>
        <div class="row">
          {props.active
            ? (
              <>
                <a class="button" href="/tournament">Name und Startpunkte</a>
                <form
                  method="post"
                  action="/tournament/end"
                  onsubmit="return confirm('Turnier endgültig beenden?')"
                >
                  <button class="button danger" type="submit">Turnier beenden</button>
                </form>
              </>
            )
            : <a class="button primary" href="/tournaments/new">Neues Turnier</a>}
        </div>
        {props.archive.length > 0 && (
          <div class="stack">
            <h3>Archiv</h3>
            <ul class="list">
              {props.archive.map((t) => (
                <li>
                  <a class="list-link" style="padding: 10px 0" href={`/games?tournament=${t.id}`}>
                    <span>{t.name}</span>
                    <span class="muted small">
                      {t.endedAt && formatDate(t.endedAt, props.timeZone)}
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <form class="card" method="post" action="/settings/password">
        <div class="stack" style="gap: 4px">
          <h2>Passwort ändern</h2>
          <span class="muted small">
            Mindestens {MIN_PASSWORD_LENGTH} Zeichen
          </span>
        </div>
        <div class="grid4">
          <div class="field">
            <label for="current">Aktuelles Passwort</label>
            <input id="current" name="current" type="password" autocomplete="current-password" required />
          </div>
          <div class="field">
            <label for="next">Neues Passwort</label>
            <input
              id="next"
              name="next"
              type="password"
              autocomplete="new-password"
              minlength={MIN_PASSWORD_LENGTH}
              required
            />
          </div>
          <div class="field">
            <label for="repeat">Wiederholen</label>
            <input
              id="repeat"
              name="repeat"
              type="password"
              autocomplete="new-password"
              minlength={MIN_PASSWORD_LENGTH}
              required
            />
          </div>
        </div>
        <div class="row" style="justify-content: flex-end">
          <button class="button primary" type="submit">Passwort speichern</button>
        </div>
      </form>

      <section class="card">
        <div class="head">
          <h2>Rohdaten</h2>
          <a class="button" href="/export/darts.csv" download>CSV herunterladen</a>
        </div>
      </section>

      <form method="post" action="/logout">
        <button class="button" type="submit">Abmelden</button>
      </form>
    </Page>
  );
}
