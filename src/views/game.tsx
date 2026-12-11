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
 * The 0 key: a zero with a face, cross-eyed and tongue out, a dart stuck in
 * its head. Lines take the key's text color.
 */
function MissIcon() {
  return (
    <svg class="miss-icon" viewBox="0 0 64 64" aria-hidden="true">
      {/* The dart, stuck in the head at an angle; the head hides its point. */}
      <g transform="translate(37 25) rotate(-45) scale(0.62)">
        <path d="M-2 0 H8" stroke="#a3a7ae" stroke-width="3" />
        <rect x="6" y="-4" width="15" height="8" rx="3" fill="#a3a7ae" />
        <path d="M21 0 H29" stroke="currentColor" stroke-width="3" />
        <path d="M26 0 L36 -9 H40 L34 0 L40 9 H36 Z" fill="#e0493e" />
      </g>
      {/* It is still wobbling. */}
      <path
        d="M46 8 Q48 4 52 3 M59 17 Q62 14 62 10"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
      />
      {/* The zero, the face. */}
      <g transform="translate(0 3) scale(0.94)">
        <ellipse cx="29" cy="38" rx="16" ry="22" fill="none" stroke="currentColor" stroke-width="6" />
        <path
          d="M20 30 l6 6 m0 -6 l-6 6 M32 30 l6 6 m0 -6 l-6 6"
          stroke="currentColor"
          stroke-width="2.5"
          stroke-linecap="round"
        />
        <path
          d="M21 46 Q25 43 29 46 T37 46"
          fill="none"
          stroke="currentColor"
          stroke-width="2.5"
          stroke-linecap="round"
        />
        <path d="M30 46.5 L35 46.5 Q35 53 32.5 53 Q30 53 30 46.5 Z" fill="#e0493e" />
      </g>
    </svg>
  );
}

/** JSON that cannot end the script element early, whatever the player names hold. */
function jsonForScript(value: unknown): string {
  return JSON.stringify(value).replaceAll("<", "\\u003c");
}
