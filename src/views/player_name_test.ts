import { assertEquals } from "@std/assert";
import { PLAYER_COLORS, playerColor } from "./player_name.tsx";

Deno.test("the first eight players each get their own color, then colors repeat", () => {
  const colors = [1, 2, 3, 4, 5, 6, 7, 8].map(playerColor);
  assertEquals(new Set(colors).size, 8);
  assertEquals(playerColor(PLAYER_COLORS.length + 1), playerColor(1));
});
