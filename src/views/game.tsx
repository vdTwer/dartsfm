import type { ScoredVisit } from "../domain/game.ts";
import type { ReplayedGame } from "../tournament.ts";
import { InputBoard } from "./board.tsx";
import { formatAverage, formatCount, formatRules } from "./format.ts";
import { Document } from "./layout.tsx";
import { threeDartAverage } from "../domain/standings.ts";

const KEYS = [...Array.from({ length: 20 }, (_, i) => String(i + 1)), "25"];

/** The screen at the board while a game runs. */
export function GamePage(props: {
  game: ReplayedGame;
  names: ReadonlyMap<number, string>;
  error?: string;
  input?: string;
}) {
  const { stored, state } = props.game;
  const current = state.players.find((p) => p.playerId === state.currentPlayerId)!;
  const currentName = props.names.get(current.playerId) ?? "";
  const lastVisit = state.visits.at(-1);

  return (
    <Document title={`Spiel ${stored.number}`} dark>
      <header class="game-top">
        <div class="row">
          <a class="back" href="/">← Übersicht</a>
          <span class="muted">Spiel {stored.number} · {formatRules(stored.rules)}</span>
        </div>
        <div class="segmented" role="group" aria-label="Eingabe">
          <a href="#" data-mode="keypad" aria-current="true">Tastenfeld</a>
          <a href="#" data-mode="board">Scheibe</a>
        </div>
        <div class="row">
          <form method="post" action={`/games/${stored.id}/undo`}>
            <button class="button" type="submit" disabled={state.visits.length === 0}>Rückgängig</button>
          </form>
          <form
            method="post"
            action={`/games/${stored.id}/abort`}
            onsubmit="return confirm('Spiel abbrechen? Alle Würfe dieses Spiels werden gelöscht.')"
          >
            <button class="button" type="submit">Abbrechen</button>
          </form>
        </div>
      </header>
      <main class="game">
        <section class="scoreboard" aria-label="Spielstand">
          {state.players.map((player) => {
            const isCurrent = player.playerId === current.playerId;
            const last = [...state.visits].reverse().find((v) => v.playerId === player.playerId);
            return (
              <article
                class={player.place ? "player-card done" : "player-card"}
                aria-current={isCurrent ? "true" : undefined}
              >
                <div class="row" style="justify-content: space-between">
                  <strong style="font-size: 20px">{props.names.get(player.playerId)}</strong>
                  {player.place && <span class="chip good">{player.place}. Platz</span>}
                  {isCurrent && <span class="chip first">Am Oche</span>}
                </div>
                <span class="num left">{player.remaining}</span>
                <span class="muted small">
                  Letzte: {last ? describeOutcome(last) : "–"} · Ø{" "}
                  {formatAverage(threeDartAverage(player.pointsScored, player.dartsThrown))} ·{" "}
                  {formatCount(player.dartsThrown, "Dart", "Darts")}
                </span>
              </article>
            );
          })}
        </section>
        <section class="entry" aria-label="Eingabe">
          {lastVisit && <LastVisitNotice visit={lastVisit} names={props.names} />}
          {props.error && <p class="notice bad" role="alert">{props.error}</p>}
          {/* The data attributes tell the browser script how to judge a visit before sending it. */}
          <form
            id="visit-form"
            class="entry-box"
            method="post"
            action={`/games/${stored.id}/visits`}
            data-remaining={String(current.remaining)}
            data-double-out={stored.rules.doubleOut ? "1" : "0"}
          >
            <label for="visit-input">
              Aufnahme von <strong>{currentName}</strong> · Rest <span class="num">{current.remaining}</span>
            </label>
            <input
              id="visit-input"
              name="input"
              type="text"
              value={props.input ?? ""}
              placeholder="Tippen oder z. B. 60"
              autocomplete="off"
              inputmode="none"
            />
            <input type="hidden" name="dartsUsed" value="3" />
            <input type="hidden" name="endsOnDouble" value="0" />
            <div class="slots" aria-hidden="true">
              <span class="slot">1. Dart</span>
              <span class="slot">2. Dart</span>
              <span class="slot">3. Dart</span>
            </div>
            <span id="visit-preview" class="small muted" aria-live="polite">
              Feld antippen, D oder T vorher für Doppel oder Triple.
            </span>
          </form>
          <div id="keypad" class="keypad">
            {KEYS.map((key) => <button type="button" data-key={key}>{key}</button>)}
            <button
              type="button"
              class="modifier"
              data-key="D"
              aria-pressed="false"
              aria-label="Doppel für den nächsten Dart"
            >
              D
            </button>
            <button
              type="button"
              class="modifier"
              data-key="T"
              aria-pressed="false"
              aria-label="Triple für den nächsten Dart"
            >
              T
            </button>
            <button type="button" class="modifier" data-key="M" aria-label="Fehlwurf">0</button>
            <button type="button" class="modifier" data-key="back" aria-label="Letzten Dart löschen">
              ⌫
            </button>
          </div>
          <div id="board" hidden>
            <InputBoard />
            <button type="button" class="button wide" data-key="M" style="margin-top: 8px">Fehlwurf</button>
          </div>
          <button class="button primary wide" type="submit" form="visit-form">Aufnahme speichern</button>
        </section>
      </main>
      <dialog id="checkout-dialog">
        <form method="dialog" class="stack" style="gap: 20px">
          <h2 id="checkout-title">Checkout</h2>
          <fieldset>
            <legend>Mit wie vielen Darts?</legend>
            <div class="choices">
              {["1", "2", "3"].map((count) => (
                <label class="choice">
                  <input type="radio" name="darts" value={count} checked={count === "3"} />
                  <span>{count}</span>
                </label>
              ))}
            </div>
          </fieldset>
          {stored.rules.doubleOut && (
            <label class="row" style="font-weight: 400">
              <input type="checkbox" name="double" checked />
              Der letzte Dart war ein Doppel oder Bull.
            </label>
          )}
          <div class="row" style="justify-content: flex-end">
            <button class="button" type="submit" value="cancel">Zurück</button>
            <button class="button primary" type="submit" value="confirm">Bestätigen</button>
          </div>
        </form>
      </dialog>
      <script type="module" src="/static/game.js"></script>
    </Document>
  );
}

/** `60`, `Bust` or `Checkout 41`. */
export function describeOutcome(visit: ScoredVisit): string {
  switch (visit.outcome.kind) {
    case "bust":
      return "Bust";
    case "checkout":
      return `Checkout ${visit.outcome.points}`;
    default:
      return String(visit.outcome.points);
  }
}

function LastVisitNotice(props: { visit: ScoredVisit; names: ReadonlyMap<number, string> }) {
  const { visit } = props;
  const name = props.names.get(visit.playerId);
  if (visit.outcome.kind === "bust") {
    return <p class="notice warn" role="status">Bust! {name} bleibt auf {visit.remainingBefore}.</p>;
  }
  if (visit.outcome.kind === "checkout") {
    return <p class="notice good" role="status">{name} checkt {visit.outcome.points} aus.</p>;
  }
  return <p class="notice" style="background: var(--surface)" role="status">{name}: {visit.outcome.points}
  </p>;
}
