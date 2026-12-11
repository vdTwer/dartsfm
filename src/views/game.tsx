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
          {FIELDS.slice(0, 10).map((key) => <button type="button" data-key={key}>{key}</button>)}
          <button type="button" class="modifier" data-key="T" aria-pressed="false" aria-label="Triple">
            T
          </button>
          {FIELDS.slice(10).map((key) => <button type="button" data-key={key}>{key}</button>)}
          <button type="button" class="wide" data-key="25" aria-label="25, mit D Bull">25</button>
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
 * The 0 key: where did that dart go? A magnifying glass shaped like a 0
 * searches, while the dart sails off out of the picture. Lines take the
 * key's text color.
 */
function MissIcon() {
  return (
    <svg class="miss-icon" viewBox="0 0 64 64" aria-hidden="true">
      {/* The glass: its rim is the 0. */}
      <path d="M36 45 L47 59" stroke="currentColor" stroke-width="7" stroke-linecap="round" />
      <ellipse
        cx="25"
        cy="31"
        rx="14"
        ry="19"
        fill="currentColor"
        fill-opacity="0.1"
        stroke="currentColor"
        stroke-width="5"
      />
      {/* The question in it. */}
      <path
        d="M20 25 Q20 19 25 19 Q30 19 30 24 Q30 28 25.5 30 L25 34"
        fill="none"
        stroke="#e0493e"
        stroke-width="3.5"
        stroke-linecap="round"
      />
      <circle cx="25" cy="40" r="2.3" fill="#e0493e" />
      {/* The dart, flying off with speed lines behind it. */}
      <g transform="translate(45 13) rotate(-30) scale(0.6)">
        <path d="M-5 -5 H-12 M-3 5 H-9" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" />
        <path d="M0 -9 H4 L10 0 L4 9 H0 L6 0 Z" fill="#e0493e" />
        <path d="M5 0 H13" stroke="currentColor" stroke-width="3" />
        <rect x="12" y="-4" width="15" height="8" rx="3" fill="#a3a7ae" />
        <path d="M26 0 H35" stroke="#a3a7ae" stroke-width="3" stroke-linecap="round" />
      </g>
    </svg>
  );
}

/** JSON that cannot end the script element early, whatever the player names hold. */
function jsonForScript(value: unknown): string {
  return JSON.stringify(value).replaceAll("<", "\\u003c");
}
