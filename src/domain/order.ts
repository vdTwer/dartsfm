/**
 * Who throws first: the family's rules for the throw order.
 *
 * @module
 */

/** Which rule set the order. `manual` means someone changed it by hand. */
export type OrderRule = "random" | "lastGameReversed" | "standingsReversed" | "manual";

/** German labels for the rules, as shown on screen. */
export const ORDER_RULE_LABELS: Readonly<Record<OrderRule, string>> = {
  random: "Zufällig",
  lastGameReversed: "Letztes Spiel rückwärts",
  standingsReversed: "Neuer Tag: Tabelle rückwärts",
  manual: "Von Hand geändert",
};

/** What the order rules need to know about the tournament so far. */
export interface OrderContext {
  /** The players of the new game, in any order. */
  readonly players: readonly number[];
  /** Today's date as `YYYY-MM-DD`. */
  readonly today: string;
  /** The latest finished game of the tournament, if any. */
  readonly lastGame: { readonly day: string; readonly placings: readonly number[] } | null;
  /**
   * Each tournament player's place in the table, 1 for the leader. Players
   * level on points and wins share a place.
   */
  readonly standingPlaces: ReadonlyMap<number, number>;
  /** Whether the tournament has finished games or imported points. */
  readonly hasHistory: boolean;
}

/**
 * Proposes the throw order for a new game.
 *
 * 1. No history yet: random.
 * 2. The last game was today: its places reversed, so last place throws first.
 * 3. Otherwise: the tournament standings reversed.
 *
 * A player missing from the list a rule sorts by throws first. Players the
 * rule cannot tell apart are ordered at random.
 *
 * @param shuffle Returns its argument in random order. Injected so tests can
 *   fix it.
 */
export function proposeOrder(
  context: OrderContext,
  shuffle: <T>(items: readonly T[]) => T[],
): { order: number[]; rule: OrderRule } {
  const shuffled = shuffle(context.players);
  if (!context.hasHistory) return { order: shuffled, rule: "random" };

  const lastGame = context.lastGame;
  const sameDay = lastGame !== null && lastGame.day === context.today;
  // A player's place (higher is worse), or -1 when the rule does not know
  // them. The stable sort keeps the random order among equal places.
  const rankOf = sameDay
    ? (player: number) => lastGame.placings.indexOf(player)
    : (player: number) => context.standingPlaces.get(player) ?? -1;
  const unranked = shuffled.filter((player) => rankOf(player) === -1);
  const ranked = shuffled.filter((player) => rankOf(player) !== -1)
    .sort((a, b) => rankOf(b) - rankOf(a));
  return {
    order: [...unranked, ...ranked],
    rule: sameDay ? "lastGameReversed" : "standingsReversed",
  };
}

/** Fisher–Yates shuffle using `Math.random`. Returns a new array. */
export function randomShuffle<T>(items: readonly T[]): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}
