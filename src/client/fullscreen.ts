/// <reference lib="dom" />
/**
 * Fullscreen for the game screen.
 *
 * Browsers allow it only after a tap and end it when the page changes, so
 * each game enters it on its first tap. Leaving it by hand (Esc or the
 * button) is respected until the next game.
 *
 * Not on iPad and iPhone: Safari ends fullscreen on every swipe down, which
 * a page cannot prevent and which is how a triple is entered. There the app
 * runs from the Home Screen instead, without Safari's bars.
 *
 * @module
 */

const button = document.querySelector<HTMLButtonElement>("#fullscreen")!;
// iPads call themselves Macs, but no Mac has a touchscreen.
const isAppleTouch = /iPhone|iPad/.test(navigator.userAgent) ||
  (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

/** @param showHint Tells the player how to get fullscreen on an iPad. */
export function setUpFullscreen(showHint: (text: string) => void): void {
  if (isAppleTouch) {
    const fromHomeScreen = matchMedia("(display-mode: standalone)").matches;
    button.hidden = fromHomeScreen;
    button.addEventListener(
      "click",
      () => showHint("Für Vollbild in Safari: Teilen, „Zum Home-Bildschirm“, dann von dort öffnen."),
    );
    return;
  }
  button.hidden = !document.fullscreenEnabled;
  if (button.hidden) return;

  let entered = false;
  document.addEventListener("click", (event) => {
    const target = event.target as Element;
    if (target.closest("#fullscreen")) {
      if (document.fullscreenElement) void document.exitFullscreen();
      else enter();
    } else if (!entered && !target.closest("a, form")) { // Those leave the game.
      enter();
    }
  });
  document.addEventListener("fullscreenchange", () => {
    if (document.fullscreenElement) entered = true;
    button.textContent = document.fullscreenElement ? "Vollbild beenden" : "Vollbild";
  });
}

function enter(): void {
  // A refusal is no reason to stop the game; the next tap tries again.
  document.documentElement.requestFullscreen({ navigationUI: "hide" }).catch(() => {});
}
