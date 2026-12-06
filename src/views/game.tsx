import type { GameRules } from "../domain/game.ts";
import type { GameSnapshot } from "../domain/snapshot.ts";
import { formatRules } from "./format.ts";
import { Document } from "./layout.tsx";

const FIELDS = Array.from({ length: 20 }, (_, i) => String(i + 1));

/**
 * The screen at the board while a game runs: all players side by side, the
 * keypad below.
 *
 * The page is a shell. The browser script fills in the scores from the
 * embedded snapshot and, after every tap, from the snapshot the server
 * answers with, so the page never reloads during a game.
 */
export function GamePage(props: {
  game: { readonly id: number; readonly number: number; readonly rules: GameRules };
  snapshot: GameSnapshot;
}) {
  const { game, snapshot } = props;
  return (
    <Document title={`Spiel ${game.number}`} dark>
      <div
        class="game-screen"
        data-game-id={String(game.id)}
        data-double-out={game.rules.doubleOut ? "1" : "0"}
      >
        <header class="game-top">
          <a class="back" href="/">← Übersicht</a>
          <span class="muted">Spiel {game.number} · {formatRules(game.rules)}</span>
          <div class="row">
            <button class="button" type="button" data-key="sound" aria-pressed="true">Ton an</button>
            <button class="button" type="button" data-key="undo">Rückgängig</button>
            <form
              method="post"
              action={`/games/${game.id}/abort`}
              onsubmit="return confirm('Spiel abbrechen? Alle Würfe dieses Spiels werden gelöscht.')"
            >
              <button class="button" type="submit">Abbrechen</button>
            </form>
          </div>
        </header>
        <section
          class="scoreboard"
          aria-label="Spielstand"
          style={`--players: ${snapshot.players.length}`}
        >
          {snapshot.players.map((player) => (
            <article class="player-card" data-player={String(player.id)}>
              <div class="player-head">
                <strong class="player-name">{player.name}</strong>
                <span class="chip" data-role="chip" hidden></span>
              </div>
              <span class="num left" data-role="remaining"></span>
              <div class="slots" data-role="slots">
                <span class="slot"></span>
                <span class="slot"></span>
                <span class="slot"></span>
              </div>
              <span class="muted small" data-role="meta"></span>
            </article>
          ))}
        </section>
        <p id="status" class="status" role="status" aria-live="polite"></p>
        <div id="keypad" class="keypad" aria-label="Tastenfeld">
          {FIELDS.map((key) => <button type="button" data-key={key}>{key}</button>)}
          <button type="button" class="modifier" data-key="D" aria-pressed="false" aria-label="Doppel">
            D
          </button>
          <button type="button" class="modifier" data-key="T" aria-pressed="false" aria-label="Triple">
            T
          </button>
          <button type="button" data-key="25" aria-label="25, mit D Bull">25</button>
          <button type="button" class="modifier" data-key="0" aria-label="Fehlwurf">0</button>
          <button type="button" class="modifier" data-key="undo" aria-label="Letzten Dart löschen">⌫</button>
        </div>
      </div>
      <script
        type="application/json"
        id="game-state"
        dangerouslySetInnerHTML={{ __html: jsonForScript(snapshot) }}
      />
      <script type="module" src="/static/game.js"></script>
    </Document>
  );
}

/** JSON that cannot end the script element early, whatever the player names hold. */
function jsonForScript(value: unknown): string {
  return JSON.stringify(value).replaceAll("<", "\\u003c");
}
