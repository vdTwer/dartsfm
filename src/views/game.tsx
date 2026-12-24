import type { GameRules } from "../domain/game.ts";
import type { GameSnapshot } from "../domain/snapshot.ts";
import { formatGameName, formatRules } from "./format.ts";
import { Document } from "./layout.tsx";
import { playerColor } from "./player_name.tsx";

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
  game: {
    readonly id: number;
    readonly tournamentId: number | null;
    readonly number: number;
    readonly rules: GameRules;
  };
  snapshot: GameSnapshot;
}) {
  const { game, snapshot } = props;
  return (
    <Document title={formatGameName(game)} dark>
      <div
        class="game-screen"
        data-game-id={String(game.id)}
        data-double-out={game.rules.doubleOut ? "1" : "0"}
      >
        <header class="game-top">
          <a class="back" href="/">← Übersicht</a>
          <span class="muted">{formatGameName(game)} · {formatRules(game.rules)}</span>
          <div class="row">
            <button class="button" type="button" id="fullscreen" hidden>Vollbild</button>
            <button class="button" type="button" data-key="sound" aria-pressed="true">Ton ist an</button>
            <button class="button" type="button" data-key="undo">Rückgängig</button>
            <form
              method="post"
              action={`/games/${game.id}/abort`}
              onsubmit="return confirm('Spiel abbrechen? Alle Würfe dieses Spiels werden gelöscht.')"
            >
              <button class="button" type="submit">Spiel abbrechen</button>
            </form>
          </div>
        </header>
        <section
          class="scoreboard"
          aria-label="Spielstand"
          style={`--players: ${snapshot.players.length}`}
        >
          {snapshot.players.map((player) => (
            <article
              class="player-card"
              data-player={String(player.id)}
              style={`--player: ${playerColor(player.id)}`}
            >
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
              <div class="player-foot">
                <span class="muted small" data-role="meta"></span>
                <span class="last-visit" data-role="last" hidden></span>
              </div>
            </article>
          ))}
        </section>
        <p id="status" class="status" role="status" aria-live="polite"></p>
        <div id="keypad" class="keypad" aria-label="Tastenfeld">
          <button type="button" class="modifier" data-key="D" aria-pressed="false" aria-label="Doppel">
            D
          </button>
          {FIELDS.slice(0, 10).map((key) => <FieldKey field={key} double={`D${key}`} triple={`T${key}`} />)}
          <button type="button" class="modifier" data-key="T" aria-pressed="false" aria-label="Triple">
            T
          </button>
          {FIELDS.slice(10).map((key) => <FieldKey field={key} double={`D${key}`} triple={`T${key}`} />)}
          <FieldKey field="25" double="Bull" wide />
          <button type="button" class="wide" data-key="0" aria-label="Fehlwurf">
            <MissIcon />
          </button>
          <button type="button" class="wide delete" data-key="undo" aria-label="Letzten Dart löschen">
            ⌫
          </button>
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

/**
 * The key of one field. Tapped it is the single, dragged down the double and
 * dragged up the triple: the drag pulls the small label from the far edge to
 * the middle, as on an iPad keyboard.
 */
function FieldKey(props: { field: string; double: string; triple?: string; wide?: boolean }) {
  const { field, double, triple } = props;
  return (
    <button type="button" class={props.wide ? "field wide" : "field"} data-key={field} aria-label={field}>
      <span class="double">{double}</span>
      <span class="single">{field}</span>
      {triple && <span class="triple">{triple}</span>}
    </button>
  );
}

/**
 * The 0 key: where did that dart go? A magnifying glass, and beside it a
 * question mark with the dart sailing off. Lines take the key's text color.
 */
function MissIcon() {
  return (
    <svg class="miss-icon" viewBox="0 0 104 64" aria-hidden="true">
      {/* The magnifying glass. */}
      <path d="M33 40 L46 54" stroke="currentColor" stroke-width="7" stroke-linecap="round" />
      <circle
        cx="23"
        cy="29"
        r="15"
        fill="currentColor"
        fill-opacity="0.1"
        stroke="currentColor"
        stroke-width="5"
      />
      <path
        d="M14 25 Q16 18 23 16"
        fill="none"
        stroke="currentColor"
        stroke-width="2.5"
        stroke-linecap="round"
      />
      {/* The question mark. */}
      <path
        d="M58 26 Q58 17 66 17 Q74 17 74 25 Q74 31 67 33.5 L66.5 40"
        fill="none"
        stroke="#e0493e"
        stroke-width="5"
        stroke-linecap="round"
      />
      <circle cx="66.5" cy="49" r="3.2" fill="#e0493e" />
      {/* The dart, flying off with speed lines behind it. */}
      <g transform="translate(84 28) rotate(-25) scale(0.5)">
        <path d="M-5 -5 H-14 M-3 5 H-10" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" />
        <path d="M0 -9 H4 L10 0 L4 9 H0 L6 0 Z" fill="#e0493e" />
        <path d="M5 0 H13" stroke="currentColor" stroke-width="3" />
        <rect x="12" y="-4" width="15" height="8" rx="3" fill="#a3a7ae" />
        <path d="M26 0 H33" stroke="#a3a7ae" stroke-width="3" stroke-linecap="round" />
      </g>
    </svg>
  );
}

/** JSON that cannot end the script element early, whatever the player names hold. */
function jsonForScript(value: unknown): string {
  return JSON.stringify(value).replaceAll("<", "\\u003c");
}
