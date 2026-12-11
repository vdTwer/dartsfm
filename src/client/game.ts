/// <reference lib="dom" />
/**
 * The game screen in the browser.
 *
 * Every tap is sent to the server as one dart, and the server answers with
 * the whole game as a {@linkcode GameSnapshot}. Taps are sent one after
 * another in the order they were made, so quick taps such as 15, 15, 15 all
 * count. Until the server answers, the screen already shows the tapped darts
 * and the score they leave. The server checks everything again.
 *
 * @module
 */

import { type Dart, dart, dartValue, formatDart, parseDart, scoreVisit } from "../domain/darts.ts";
import type { GameSnapshot } from "../domain/snapshot.ts";
import { announce, play, prepareSound, silence, unlockSound } from "./sound.ts";

const screen = document.querySelector<HTMLElement>(".game-screen")!;
const gameId = screen.dataset.gameId!;
const doubleOut = screen.dataset.doubleOut === "1";
const status = document.querySelector<HTMLElement>("#status")!;
const soundButton = document.querySelector<HTMLButtonElement>("[data-key='sound']")!;
/** How long the finish fanfare and the call play before the results page opens, in ms. */
const RESULTS_DELAY = 3500;
const average = new Intl.NumberFormat("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** The game as the server last reported it. */
let snapshot: GameSnapshot = JSON.parse(document.querySelector("#game-state")!.textContent!);
/** Darts tapped but not yet answered by the server, oldest first. */
let pending: Dart[] = [];
/** `D` or `T` when the next field tapped is a double or triple. */
let modifier: "D" | "T" | null = null;
/** Requests run one at a time, in this chain. */
let queue: Promise<void> = Promise.resolve();
/** Goes up when a request fails, so the taps queued behind it are dropped. */
let generation = 0;
let soundOn = localStorage.getItem("darts-sound") !== "off";

// Pointerdown fires for every touch, even for two quick taps on the same
// button, where iOS may swallow the second click. Clicks still come from the
// keyboard (detail 0), so the screen works without a touchscreen too.
document.addEventListener("pointerdown", (event) => {
  const button = (event.target as Element).closest<HTMLButtonElement>("button[data-key]");
  if (!button || button.disabled) return;
  event.preventDefault();
  press(button);
});
document.addEventListener("click", (event) => {
  const button = (event.target as Element).closest<HTMLButtonElement>("button[data-key]");
  if (button && event.detail === 0) press(button);
});
// Browsers let sound start only after a touch, and count only some events
// as one: touchend on iOS, mousedown and keydown everywhere.
for (const type of ["touchend", "mousedown", "keydown"]) {
  document.addEventListener(type, () => soundOn && unlockSound(), { passive: true });
}

function press(button: HTMLButtonElement): void {
  const key = button.dataset.key!;
  if (key === "sound") {
    soundOn = !soundOn;
    localStorage.setItem("darts-sound", soundOn ? "on" : "off");
    if (soundOn) {
      unlockSound();
      play("key");
    } else {
      silence();
    }
    render();
    return;
  }
  if (soundOn) play("key");
  button.classList.add("pressed");
  setTimeout(() => button.classList.remove("pressed"), 120);

  if (key === "D" || key === "T") {
    modifier = modifier === key ? null : key;
  } else if (key === "undo") {
    modifier = null;
    send("darts/undo");
  } else {
    const segment = Number(key);
    const thrown = dart(segment, segment === 0 ? 1 : modifier === "T" ? 3 : modifier === "D" ? 2 : 1);
    modifier = null;
    if (thrown) {
      pending.push(thrown);
      send("darts", thrown);
    }
  }
  render();
}

/**
 * The announcer: the visit's points in German, after the bust or finish
 * sound where there is one.
 */
function callOut(visit: NonNullable<GameSnapshot["lastVisit"]>): void {
  if (!soundOn) return;
  if (visit.kind === "scored") {
    announce(String(visit.points));
    return;
  }
  play(visit.kind === "bust" ? "bust" : "finish");
  const name = snapshot.players.find((p) => p.id === visit.playerId)?.name ?? "";
  const words = visit.kind === "bust" ? "Überworfen" : `${name} checkt ${visit.points} aus`;
  // Speak once the sad trombone has wailed, or over the fanfare's ringing tail.
  setTimeout(() => announce(words), visit.kind === "bust" ? 1500 : 600);
}

/** Queues a request. Its answer replaces the snapshot. */
function send(path: string, thrown?: Dart): void {
  const sentIn = generation;
  queue = queue.then(async () => {
    if (sentIn !== generation) return;
    try {
      const response = await fetch(`/games/${gameId}/${path}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(thrown ? { segment: thrown.segment, multiplier: thrown.multiplier } : {}),
      });
      // An expired session answers with the login page.
      if (!response.headers.get("content-type")?.includes("application/json")) {
        location.assign("/login");
        return;
      }
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Das hat nicht geklappt.");
      snapshot = body;
      if (thrown) pending.shift();
      // A dart that leaves no open visit ended one: call it out.
      if (thrown && snapshot.openDarts.length === 0 && snapshot.lastVisit) callOut(snapshot.lastVisit);
      if (snapshot.finished) {
        setTimeout(() => location.assign(`/games/${gameId}`), soundOn ? RESULTS_DELAY : 0);
      }
      render();
    } catch (error) {
      generation++;
      pending = [];
      render();
      status.textContent = error instanceof TypeError
        ? "Keine Verbindung zum Server. Bitte die letzten Darts prüfen."
        : (error as Error).message;
      status.className = "status bad";
    }
  });
}

/**
 * The current player's visit so far, with the tapped darts the server has not
 * answered yet. Darts beyond the third belong to the next player and wait
 * for the server's answer.
 */
function openVisit(): { darts: Dart[]; remainingBefore: number } | null {
  const current = snapshot.players.find((p) => p.id === snapshot.currentPlayerId);
  if (!current) return null;
  const confirmed = snapshot.openDarts.map((label) => {
    const parsed = parseDart(label);
    if (!parsed.ok) throw new Error(`Unknown dart ${label}`);
    return parsed.value;
  });
  const remainingBefore = current.remaining + confirmed.reduce((sum, d) => sum + dartValue(d), 0);
  return { darts: [...confirmed, ...pending].slice(0, 3), remainingBefore };
}

function render(): void {
  const visit = openVisit();
  const outcome = visit && visit.darts.length > 0
    ? scoreVisit({ kind: "darts", darts: visit.darts }, { remaining: visit.remainingBefore, doubleOut })
    : null;

  for (const player of snapshot.players) {
    const card = document.querySelector<HTMLElement>(`[data-player='${player.id}']`)!;
    const isCurrent = player.id === snapshot.currentPlayerId;
    const field = (role: string) => card.querySelector<HTMLElement>(`[data-role='${role}']`)!;
    card.toggleAttribute("aria-current", isCurrent);
    card.classList.toggle("done", player.place !== null);

    const chip = field("chip");
    chip.hidden = player.place === null && !isCurrent;
    chip.textContent = player.place !== null ? `${player.place}. Platz` : "Am Oche";
    chip.className = player.place !== null ? "chip good" : "chip first";

    field("remaining").textContent = String(
      isCurrent && visit && outcome ? visit.remainingBefore - outcome.points : player.remaining,
    );
    const shown = isCurrent && visit ? visit.darts : [];
    [...field("slots").children].forEach((slot, index) => {
      const d = shown.at(index);
      slot.textContent = d ? formatDart(d) : "";
      slot.classList.toggle("filled", d !== undefined);
    });
    field("slots").classList.toggle("bust", isCurrent && outcome?.kind === "bust");
    const last = field("last");
    last.hidden = player.lastVisit === null;
    if (player.lastVisit) {
      last.className = `last-visit ${player.lastVisit.kind}`;
      last.textContent = player.lastVisit.kind === "bust"
        ? "Bust"
        : `${player.lastVisit.kind === "checkout" ? "Check" : "Zuletzt"} ${player.lastVisit.points}`;
      last.title = "Letzte Aufnahme";
    }
    field("meta").textContent = `Ø ${player.average === null ? "–" : average.format(player.average)} · ` +
      `${player.dartsThrown} ${player.dartsThrown === 1 ? "Dart" : "Darts"}`;
  }

  for (const key of document.querySelectorAll<HTMLButtonElement>("#keypad [data-key='D'], [data-key='T']")) {
    key.setAttribute("aria-pressed", String(key.dataset.key === modifier));
  }
  // There is no triple bull, and no dart after the game.
  for (const key of document.querySelectorAll<HTMLButtonElement>("#keypad button")) {
    key.disabled = snapshot.finished || (key.dataset.key === "25" && modifier === "T");
  }
  soundButton.setAttribute("aria-pressed", String(soundOn));
  soundButton.textContent = soundOn ? "Ton an" : "Ton aus";

  status.className = `status ${snapshot.lastVisit?.kind ?? ""}`;
  status.textContent = describeLastVisit();
}

/** `Anna: T20 T20 20 = 140`, `Bust! Anna bleibt auf 32.` or `Anna checkt 40 aus.` */
function describeLastVisit(): string {
  const last = snapshot.lastVisit;
  if (!last) return "Erster Dart: Feld antippen, D oder T vorher für Doppel oder Triple.";
  const name = snapshot.players.find((p) => p.id === last.playerId)?.name ?? "";
  const darts = last.darts.join(" ");
  if (last.kind === "bust") return `Bust! ${name}: ${darts}`;
  if (last.kind === "checkout") return `${name} checkt ${last.points} aus: ${darts}`;
  return `${name}: ${darts} = ${last.points}`;
}

prepareSound();
render();
