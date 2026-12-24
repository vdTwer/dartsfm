/**
 * Dragging a key of the keypad, as on an iPad keyboard: up for the double,
 * down for the triple. Pure, so it can be tested without a browser.
 *
 * @module
 */

import { type Dart, dart } from "../domain/darts.ts";

/** How far a key must be dragged to count, in CSS pixels. A shaky tap stays well below. */
export const DRAG_DISTANCE = 24;

/**
 * The dart a drag aims at, or `null` when the drag is too short or the field
 * has no such ring (a miss, or a triple bull): then it counts as a tap.
 *
 * @param dy How far the finger moved down from where it went down; negative is up.
 */
export function draggedDart(segment: number, dy: number): Dart | null {
  if (Math.abs(dy) < DRAG_DISTANCE) return null;
  return dart(segment, dy < 0 ? 2 : 3);
}
