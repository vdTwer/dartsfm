/// <reference lib="dom" />
/**
 * The game screen in the browser: keypad, board and typed input.
 *
 * Taps add darts to the input line. The visit is sent by itself after the
 * third dart, a checkout or a bust. A typed total that would end the game
 * asks how many darts it took first. The server checks everything again.
 *
 * @module
 */

import { parseVisit, scoreVisit } from "../domain/darts.ts";

const form = document.querySelector<HTMLFormElement>("#visit-form")!;
const input = form.querySelector<HTMLInputElement>("#visit-input")!;
const preview = form.querySelector<HTMLElement>("#visit-preview")!;
const slots = [...form.querySelectorAll<HTMLElement>(".slot")];
const dialog = document.querySelector<HTMLDialogElement>("#checkout-dialog")!;
const rules = { remaining: Number(form.dataset.remaining), doubleOut: form.dataset.doubleOut === "1" };
const hint = preview.textContent ?? "";

/** `D` or `T` when the next tapped field is a double or triple. */
let modifier: "D" | "T" | null = null;

function darts(): string[] {
  return input.value.split("+").map((part) => part.trim()).filter(Boolean);
}

function setField(name: string, value: string): void {
  form.querySelector<HTMLInputElement>(`input[name="${name}"]`)!.value = value;
}

function setModifier(next: "D" | "T" | null): void {
  modifier = next;
  for (const button of document.querySelectorAll<HTMLButtonElement>("[data-key='D'], [data-key='T']")) {
    button.setAttribute("aria-pressed", String(button.dataset.key === modifier));
  }
  // There is no triple bull.
  document.querySelector<HTMLButtonElement>("#keypad [data-key='25']")!.disabled = modifier === "T";
}

/** Shows the darts in the slots and what the visit adds up to. */
function render(): void {
  const listed = darts();
  slots.forEach((slot, index) => {
    const part = listed.at(index);
    const shown = part
      ? part.toUpperCase().replace(/^S/, "").replace(/^(M|0)$/, "0").replace(/^(D25|50)$/, "Bull")
      : "";
    slot.textContent = shown || `${index + 1}. Dart`;
    slot.classList.toggle("filled", shown !== "");
  });
  if (input.value.trim() === "") {
    preview.textContent = hint;
    return;
  }
  const parsed = parseVisit(input.value);
  if (!parsed.ok) {
    preview.textContent = parsed.error;
    return;
  }
  const outcome = scoreVisit(parsed.value, rules);
  preview.textContent = outcome.kind === "bust"
    ? "Bust"
    : `${outcome.points} Punkte${outcome.kind === "checkout" ? " · Checkout" : ""}`;
}

/** Adds a dart like `T20`, `S5` or `M`, and sends the visit once it is decided. */
function addDart(code: string): void {
  input.value = [...darts(), code].join("+");
  setModifier(null);
  render();
  const parsed = parseVisit(input.value);
  if (!parsed.ok || parsed.value.kind !== "darts") return;
  if (parsed.value.darts.length === 3 || scoreVisit(parsed.value, rules).kind !== "scored") {
    form.requestSubmit();
  }
}

function pressKey(key: string): void {
  if (key === "D" || key === "T") setModifier(modifier === key ? null : key);
  else if (key === "back") {
    input.value = darts().slice(0, -1).join("+");
    setModifier(null);
    render();
  } else if (key === "M") addDart("M");
  else addDart(`${modifier ?? "S"}${key}`);
}

document.addEventListener("click", (event) => {
  const target = event.target as Element;
  const key = target.closest<HTMLElement>("[data-key]");
  if (key) pressKey(key.dataset.key!);
  const field = target.closest<SVGElement>("[data-dart]");
  if (field) addDart(field.dataset.dart!);
  const mode = target.closest<HTMLElement>("[data-mode]");
  if (mode) {
    event.preventDefault();
    showMode(mode.dataset.mode === "board" ? "board" : "keypad");
  }
});

// Board fields are focusable; Enter or Space taps them.
document.addEventListener("keydown", (event) => {
  const field = event.target instanceof Element ? event.target.closest<SVGElement>("[data-dart]") : null;
  if (field && (event.key === "Enter" || event.key === " ")) {
    event.preventDefault();
    addDart(field.dataset.dart!);
  }
});

input.addEventListener("input", render);

form.addEventListener("submit", (event) => {
  const parsed = parseVisit(input.value);
  if (!parsed.ok) {
    event.preventDefault();
    preview.textContent = parsed.error;
    return;
  }
  // A total that would end the game needs its dart count first.
  if (parsed.value.kind === "total" && parsed.value.total === rules.remaining && !form.dataset.confirmed) {
    event.preventDefault();
    dialog.querySelector("h2")!.textContent = `Checkout ${parsed.value.total}`;
    dialog.showModal();
  }
});

dialog.addEventListener("close", () => {
  if (dialog.returnValue !== "confirm") return;
  const choice = new FormData(dialog.querySelector("form")!);
  setField("dartsUsed", String(choice.get("darts") ?? "3"));
  setField("endsOnDouble", choice.get("double") ? "1" : "0");
  form.dataset.confirmed = "1";
  form.requestSubmit();
});

function showMode(mode: "keypad" | "board"): void {
  document.querySelector("#keypad")!.toggleAttribute("hidden", mode !== "keypad");
  document.querySelector("#board")!.toggleAttribute("hidden", mode !== "board");
  for (const link of document.querySelectorAll<HTMLElement>("[data-mode]")) {
    link.setAttribute("aria-current", String(link.dataset.mode === mode));
  }
  localStorage.setItem("darts-input-mode", mode);
}

showMode(localStorage.getItem("darts-input-mode") === "board" ? "board" : "keypad");
render();
