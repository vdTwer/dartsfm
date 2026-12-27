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
import { DRAG_DISTANCE, draggedDart } from "./drag.ts";
import { setUpFullscreen } from "./fullscreen.ts";
import { callOut, play, prepareSound, silence, unlockSound } from "./sound.ts";

const screen = document.querySelector<HTMLElement>(".game-screen")!;
const gameId = screen.dataset.gameId!;
const doubleOut = screen.dataset.doubleOut === "1";
const status = document.querySelector<HTMLElement>("#status")!;
const soundButton = document.querySelector<HTMLButtonElement>("[data-key='sound']")!;
/** How long a key shows what it counted before it goes back, in ms: a tap, and a double or triple. */
const SHOW_TAP = 120;
const SHOW_DRAG = 450;
/** How long the finish fanfare plays before the results page opens, in ms. */
const RESULTS_DELAY = 2000;
const average = new Intl.NumberFormat("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** The game as the server last reported it. */
let snapshot: GameSnapshot = JSON.parse(document.querySelector("#game-state")!.textContent!);
/** Darts tapped but not yet answered by the server, oldest first. */
let pending: Dart[] = [];
/** The field key under a finger, and where the finger went down. */
let held: { button: HTMLButtonElement; pointerId: number; startY: number } | null = null;
/** The timers that put released keys back. */
const settling = new Map<HTMLButtonElement, ReturnType<typeof setTimeout>>();
/** Requests run one at a time, in this chain. */
let queue: Promise<void> = Promise.resolve();
/** Goes up when a request fails, so the taps queued behind it are dropped. */
let generation = 0;
let soundOn = localStorage.getItem("darts-sound") !== "off";

// Pointerdown fires for every touch, even for two quick taps on the same
// button, where iOS may swallow the second click. Clicks still come from the
// keyboard (detail 0), so the screen works without a touchscreen too.
//
// Fields count when the finger lifts, since it may drag the key first; all
// other keys count at once.
document.addEventListener("pointerdown", (event) => {
  const button = (event.target as Element).closest<HTMLButtonElement>("button[data-key]");
  if (!button || button.disabled) return;
  event.preventDefault();
  release(); // Two thumbs overlap in quick typing: the earlier key counts first.
  if (button.disabled) return; // That dart may have changed what can be pressed.
  if (!button.classList.contains("field")) {
    press(button);
    return;
  }
  if (soundOn) play("key");
  button.setPointerCapture(event.pointerId);
  clearTimeout(settling.get(button));
  showDrag(button, 0);
  button.classList.add("pressed");
  held = { button, pointerId: event.pointerId, startY: event.clientY };
});
document.addEventListener("pointermove", (event) => {
  if (held?.pointerId === event.pointerId) showDrag(held.button, event.clientY - held.startY);
});
document.addEventListener("pointerup", (event) => {
  if (held?.pointerId === event.pointerId) release(event.clientY);
});
document.addEventListener("pointercancel", (event) => {
  if (held?.pointerId !== event.pointerId) return;
  settle(held.button, 0);
  held = null;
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

/** Counts the held key, if there is one. Without `y`, where it was last dragged to. */
function release(y?: number): void {
  if (!held) return;
  const { button, startY } = held;
  held = null;
  const dy = y === undefined ? Number(button.dataset.dy) : y - startY;
  const segment = Number(button.dataset.key);
  const dragged = draggedDart(segment, dy);
  showDrag(button, dragged ? dy : 0); // A quick flick still slides all the way.
  settle(button, dragged ? SHOW_DRAG : SHOW_TAP);
  if (button.disabled) return; // The game ended meanwhile.
  throwDart(dragged ?? dart(segment, 1)!);
  render();
}

/** Moves the key's double or triple label with the finger, and colors the key once it counts. */
function showDrag(button: HTMLButtonElement, dy: number): void {
  const segment = Number(button.dataset.key);
  const pull = Math.min(Math.abs(dy) / DRAG_DISTANCE, 1);
  const hasRing = dart(segment, dy > 0 ? 2 : 3) !== null;
  button.dataset.dy = String(dy);
  button.style.setProperty("--to-double", String(dy > 0 && hasRing ? pull : 0));
  button.style.setProperty("--to-triple", String(dy < 0 && hasRing ? pull : 0));
  button.classList.toggle("dragged", draggedDart(segment, dy) !== null);
}

/** Puts a key back as it was after `delay` ms. */
function settle(button: HTMLButtonElement, delay: number): void {
  clearTimeout(settling.get(button));
  settling.set(
    button,
    setTimeout(() => {
      showDrag(button, 0);
      button.classList.remove("pressed");
    }, delay),
  );
}

function throwDart(thrown: Dart): void {
  pending.push(thrown);
  send("darts", thrown);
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
  setTimeout(() => button.classList.remove("pressed"), SHOW_TAP);

  if (key === "undo") send("darts/undo");
  else throwDart(dart(Number(key), 1)!);
  render();
}

/** Calls out a finished visit's points, or plays the bust or finish sound. */
function announce(visit: NonNullable<GameSnapshot["lastVisit"]>): void {
  if (!soundOn) return;
  if (visit.kind === "scored") void callOut(visit.points).catch(() => {}); // A lost call is no reason to stop.
  else play(visit.kind === "bust" ? "bust" : "finish");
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
      if (thrown && snapshot.openDarts.length === 0 && snapshot.lastVisit) announce(snapshot.lastVisit);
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
    chip.hidden = player.place === null;
    chip.textContent = `${player.place}. Platz`;

    field("remaining").textContent = String(
      isCurrent && visit && outcome ? visit.remainingBefore - outcome.points : player.remaining,
    );
    // The last visit stays, muted, until the player's next dart.
    const thrown = isCurrent && visit ? visit.darts : [];
    const isPast = thrown.length === 0;
    const labels = isPast ? player.lastVisit?.darts ?? [] : thrown.map(formatDart);
    [...field("slots").children].forEach((slot, index) => {
      const label = labels.at(index);
      slot.textContent = label ?? "";
      slot.classList.toggle("filled", label !== undefined && !isPast);
      slot.classList.toggle("past", label !== undefined && isPast);
    });
    field("slots").classList.toggle("bust", isCurrent && outcome?.kind === "bust");
    // Kept in the layout while empty, so the keys below never move.
    const last = field("last");
    const lastVisit = isPast ? player.lastVisit : null;
    last.className = `last-visit ${lastVisit?.kind ?? "empty"}`;
    last.textContent = lastVisit?.kind === "bust" ? "Bust" : String(lastVisit?.points ?? 0);
    field("meta").textContent = `Ø ${player.average === null ? "–" : average.format(player.average)}`;
  }

  // No dart after the game.
  for (const key of document.querySelectorAll<HTMLButtonElement>("#keypad button")) {
    key.disabled = snapshot.finished;
  }
  soundButton.setAttribute("aria-pressed", String(soundOn));
  soundButton.textContent = soundOn ? "Ton ist an" : "Ton ist aus";

  status.textContent = "";
}

prepareSound();
setUpFullscreen((hint) => status.textContent = hint);
render();
