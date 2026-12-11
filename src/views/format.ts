/**
 * German number and date formatting for the views.
 *
 * @module
 */

const oneDecimal = new Intl.NumberFormat("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** `38,4`, or a dash when there is no value. */
export function formatAverage(value: number | null): string {
  return value === null ? "–" : oneDecimal.format(value);
}

/** `52 %` for 0.52. */
export function formatPercent(share: number): string {
  return `${Math.round(share * 100)} %`;
}

/** `Samstag, 5. Dezember 2026` for `2026-12-05`. */
export function formatDay(day: string): string {
  return new Intl.DateTimeFormat("de-DE", { dateStyle: "full", timeZone: "UTC" }).format(
    new Date(`${day}T00:00:00Z`),
  );
}

/** `5.12.` for `2026-12-05`. */
export function formatShortDay(day: string): string {
  const [, month, date] = day.split("-").map(Number);
  return `${date}.${month}.`;
}

/** `19:40` for an ISO timestamp, in the given time zone. */
export function formatTime(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("de-DE", { timeStyle: "short", timeZone }).format(new Date(iso));
}

/** `5. Dezember 2026` for an ISO timestamp, in the given time zone. */
export function formatDate(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("de-DE", { dateStyle: "long", timeZone }).format(new Date(iso));
}

/** `301 · Single Out`. */
export function formatRules(rules: { startScore: number; doubleOut: boolean }): string {
  return `${rules.startScore} · ${rules.doubleOut ? "Double Out" : "Single Out"}`;
}

/** `1 Spiel`, `3 Spiele`: the count with the matching German word. */
export function formatCount(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** `Spiel 4` for a tournament game, `Freundschaftsspiel 2` for a friendly game. */
export function formatGameName(game: { tournamentId: number | null; number: number }): string {
  return `${game.tournamentId === null ? "Freundschaftsspiel" : "Spiel"} ${game.number}`;
}
