import { assertEquals } from "@std/assert";
import { DRAG_DISTANCE, draggedDart } from "./drag.ts";

Deno.test("dragging a key up is a double, down a triple, and a shaky tap neither", () => {
  assertEquals(draggedDart(20, -DRAG_DISTANCE), { segment: 20, multiplier: 2 });
  assertEquals(draggedDart(20, DRAG_DISTANCE), { segment: 20, multiplier: 3 });
  assertEquals(draggedDart(20, DRAG_DISTANCE - 1), null);
  assertEquals(draggedDart(20, 1 - DRAG_DISTANCE), null);
});

Deno.test("a drag to a ring the field does not have counts as a tap", () => {
  assertEquals(draggedDart(25, -100), { segment: 25, multiplier: 2 });
  assertEquals(draggedDart(25, 100), null, "no triple bull");
  assertEquals(draggedDart(0, -100), null);
  assertEquals(draggedDart(0, 100), null);
});
