/**
 * Darts and visits: what a player throws, how it is typed, and what it scores.
 *
 * Everything here is pure. Text from the keypad or keyboard enters through
 * {@linkcode parseVisit}; every other function trusts the types it gets.
 *
 * @module
 */

/**
 * One dart as it landed.
 *
 * Invariant: `segment` is 0 (a miss), 1 to 20, or 25 (the bull).
 * A miss always has `multiplier` 1, and the bull never has `multiplier` 3.
 * {@linkcode parseDart} and {@linkcode dart} are the only ways to make one.
 */
export interface Dart {
  readonly segment: number;
  readonly multiplier: 1 | 2 | 3;
}

/**
 * One turn of up to three darts.
 *
 * - `darts`: each dart is known (keypad, board, or typed like `T20+5`).
 *   Holds 1 to 3 darts. `endedEarly` marks a visit that was entered as
 *   whole with fewer than three darts listed (before every dart was saved);
 *   it counts as three darts and takes no more.
 * - `total`: only the sum is known (typed like `60`). `dartsUsed` and
 *   `endsOnDouble` only matter when the visit ends the game.
 */
export type Visit =
  | { readonly kind: "darts"; readonly darts: readonly Dart[]; readonly endedEarly?: boolean }
  | {
    readonly kind: "total";
    readonly total: number;
    readonly dartsUsed: 1 | 2 | 3;
    readonly endsOnDouble: boolean;
  };

/** The rules a visit is scored under. */
export interface ScoringRules {
  /** Points the player still needs before this visit. Always at least 1. */
  readonly remaining: number;
  readonly doubleOut: boolean;
}

/**
 * What a visit did.
 *
 * `points` is what came off the score (0 for a bust). `darts` is how many
 * darts count toward the average: a bust or checkout stops at the dart that
 * decided it.
 */
export type VisitOutcome =
  | { readonly kind: "scored"; readonly points: number; readonly darts: number }
  | { readonly kind: "checkout"; readonly points: number; readonly darts: number }
  | { readonly kind: "bust"; readonly points: 0; readonly darts: number };

/** A successful parse, or a German message saying what is wrong. */
export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

const MAX_DARTS = 3;

/**
 * Makes a dart, or returns `null` when no such field exists.
 *
 * @param segment 0 for a miss, 1 to 20, or 25 for the bull.
 * @param multiplier 1, 2 or 3. A miss is always 1; the bull is 1 or 2.
 */
export function dart(segment: number, multiplier: 1 | 2 | 3): Dart | null {
  if (segment === 0) return multiplier === 1 ? { segment, multiplier } : null;
  if (segment === 25) return multiplier < 3 ? { segment, multiplier } : null;
  if (Number.isInteger(segment) && segment >= 1 && segment <= 20) {
    return { segment, multiplier };
  }
  return null;
}

/** The points a dart scores. */
export function dartValue(d: Dart): number {
  return d.segment * d.multiplier;
}

/** Whether a dart counts as a double for double out (the bull does). */
export function isDouble(d: Dart): boolean {
  return d.multiplier === 2;
}

/** A short label: `20`, `D20`, `T20`, `25`, `Bull`, or `0` for a miss. */
export function formatDart(d: Dart): string {
  if (d.segment === 25) return d.multiplier === 2 ? "Bull" : "25";
  if (d.multiplier === 2) return `D${d.segment}`;
  if (d.multiplier === 3) return `T${d.segment}`;
  return String(d.segment);
}

/**
 * Reads one dart such as `20`, `S20`, `D16`, `T20`, `25`, `D25`, `50`,
 * `Bull`, `M` or `0`. Letters may be lower case.
 */
export function parseDart(text: string): Parsed<Dart> {
  const token = text.trim().toUpperCase();
  if (token === "M" || token === "0") return { ok: true, value: { segment: 0, multiplier: 1 } };
  if (token === "50" || token === "BULL" || token === "DB") {
    return { ok: true, value: { segment: 25, multiplier: 2 } };
  }
  const match = /^([SDT]?)(\d{1,2})$/.exec(token);
  if (match) {
    const multiplier = match[1] === "D" ? 2 : match[1] === "T" ? 3 : 1;
    const parsed = dart(Number(match[2]), multiplier);
    if (parsed) return { ok: true, value: parsed };
  }
  return { ok: false, error: `„${text.trim()}“ ist kein Feld.` };
}

/**
 * Reads a visit as typed.
 *
 * - A plain number (`60`) is a total for three darts.
 * - Otherwise one to three darts joined by `+` (`T20+20+5`, `D16`).
 *
 * Spaces are ignored. A total no three darts can score, such as 179, is an error.
 */
export function parseVisit(text: string): Parsed<Visit> {
  const compact = text.replace(/\s+/g, "");
  if (compact === "") return { ok: false, error: "Bitte eine Aufnahme eingeben." };

  if (/^\d+$/.test(compact)) {
    const total = Number(compact);
    if (!REACHABLE_TOTALS.has(total)) {
      return { ok: false, error: `${total} kann man mit drei Darts nicht werfen.` };
    }
    return { ok: true, value: { kind: "total", total, dartsUsed: 3, endsOnDouble: false } };
  }

  const tokens = compact.split("+");
  if (tokens.length > MAX_DARTS) return { ok: false, error: "Höchstens drei Darts pro Aufnahme." };
  const darts: Dart[] = [];
  for (const token of tokens) {
    const parsed = parseDart(token);
    if (!parsed.ok) return parsed;
    darts.push(parsed.value);
  }
  return { ok: true, value: { kind: "darts", darts } };
}

/** The sum a visit names, before any bust rule. */
export function visitTotal(visit: Visit): number {
  return visit.kind === "total" ? visit.total : visit.darts.reduce((sum, d) => sum + dartValue(d), 0);
}

/**
 * Scores a visit.
 *
 * Darts are counted one by one. The first dart that leaves 0 checks out; the
 * first that goes below 0, or (with double out) leaves 1 or reaches 0 without
 * a double, busts. Darts listed after that dart are ignored.
 * A visit given as a total is judged the same way on its sum.
 */
export function scoreVisit(visit: Visit, rules: ScoringRules): VisitOutcome {
  if (visit.kind === "total") {
    return judge({
      remaining: rules.remaining,
      scored: visit.total,
      endsOnDouble: visit.endsOnDouble,
      darts: visit.dartsUsed,
      doubleOut: rules.doubleOut,
    }) ?? { kind: "scored", points: visit.total, darts: MAX_DARTS };
  }

  let scored = 0;
  for (const [index, d] of visit.darts.entries()) {
    scored += dartValue(d);
    const outcome = judge({
      remaining: rules.remaining,
      scored,
      endsOnDouble: isDouble(d),
      darts: index + 1,
      doubleOut: rules.doubleOut,
    });
    if (outcome) return outcome;
  }
  return { kind: "scored", points: scored, darts: MAX_DARTS };
}

/**
 * Bust or checkout after `scored` points of a visit, or `null` when the
 * visit goes on.
 */
function judge(
  { remaining, scored, endsOnDouble, darts, doubleOut }: {
    remaining: number;
    scored: number;
    endsOnDouble: boolean;
    darts: number;
    doubleOut: boolean;
  },
): VisitOutcome | null {
  const rest = remaining - scored;
  if (rest < 0 || (doubleOut && rest === 1)) return { kind: "bust", points: 0, darts };
  if (rest === 0) {
    if (doubleOut && !endsOnDouble) return { kind: "bust", points: 0, darts };
    return { kind: "checkout", points: scored, darts };
  }
  return null;
}

/**
 * Checks a visit given as a total that would end the game: can that total be
 * thrown with `dartsUsed` darts (the last one a double, with double out)?
 *
 * @returns `null` when it can, else a German message.
 */
export function checkoutError(visit: Visit, rules: ScoringRules): string | null {
  if (visit.kind !== "total" || visit.total !== rules.remaining) return null;
  if (rules.doubleOut && !visit.endsOnDouble) return null; // scored as a bust, which is always possible
  const possible = rules.doubleOut ? DOUBLE_FINISHES.at(visit.dartsUsed) : SUMS.at(visit.dartsUsed);
  if (possible?.has(visit.total)) return null;
  const darts = visit.dartsUsed === 1 ? "einem Dart" : `${visit.dartsUsed} Darts`;
  return `${visit.total} kann man nicht mit ${darts} auschecken.`;
}

/** Whether three darts can end the game from `rules.remaining`. */
export function canCheckOut(rules: ScoringRules): boolean {
  return (rules.doubleOut ? DOUBLE_FINISHES : SUMS)[MAX_DARTS].has(rules.remaining);
}

/** The darts a visit lists, or an empty list when only its total is known. */
export function visitDarts(visit: Visit): readonly Dart[] {
  return visit.kind === "darts" ? visit.darts : [];
}

/** Every value one dart can score, a miss included. */
const SINGLE_DART_VALUES: readonly number[] = allDarts().map(dartValue);

/** Every dart there is, each field once. */
export function allDarts(): Dart[] {
  const darts: Dart[] = [{ segment: 0, multiplier: 1 }, { segment: 25, multiplier: 1 }, {
    segment: 25,
    multiplier: 2,
  }];
  for (let segment = 1; segment <= 20; segment++) {
    for (const multiplier of [1, 2, 3] as const) darts.push({ segment, multiplier });
  }
  return darts;
}

/** `SUMS[k]`: every sum k darts can score. `SUMS[0]` is {0}. */
const SUMS: readonly Set<number>[] = (() => {
  const sums = [new Set([0])];
  for (let k = 1; k <= MAX_DARTS; k++) {
    const next = new Set<number>();
    for (const before of sums[k - 1]) for (const value of SINGLE_DART_VALUES) next.add(before + value);
    sums.push(next);
  }
  return sums;
})();

/** `DOUBLE_FINISHES[k]`: every sum k darts can score with a double last. */
const DOUBLE_FINISHES: readonly Set<number>[] = (() => {
  const doubles = allDarts().filter(isDouble).map(dartValue);
  const finishes = [new Set<number>()];
  for (let k = 1; k <= MAX_DARTS; k++) {
    const next = new Set<number>();
    for (const before of SUMS[k - 1]) for (const value of doubles) next.add(before + value);
    finishes.push(next);
  }
  return finishes;
})();

const REACHABLE_TOTALS = SUMS[MAX_DARTS];
