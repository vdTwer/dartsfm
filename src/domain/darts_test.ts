import { assertEquals } from "@std/assert";
import {
  canCheckOut,
  checkoutError,
  type Dart,
  formatDart,
  parseDart,
  parseVisit,
  scoreVisit,
  type Visit,
} from "./darts.ts";

function darts(text: string): Visit {
  const parsed = parseVisit(text);
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.value;
}

function total(value: number, dartsUsed: 1 | 2 | 3 = 3, endsOnDouble = false): Visit {
  return { kind: "total", total: value, dartsUsed, endsOnDouble };
}

Deno.test("parseDart reads every way to write a field", () => {
  const cases: [string, Dart][] = [
    ["20", { segment: 20, multiplier: 1 }],
    ["s20", { segment: 20, multiplier: 1 }],
    ["D16", { segment: 16, multiplier: 2 }],
    ["t20", { segment: 20, multiplier: 3 }],
    ["25", { segment: 25, multiplier: 1 }],
    ["D25", { segment: 25, multiplier: 2 }],
    ["50", { segment: 25, multiplier: 2 }],
    ["Bull", { segment: 25, multiplier: 2 }],
    ["M", { segment: 0, multiplier: 1 }],
    ["0", { segment: 0, multiplier: 1 }],
  ];
  for (const [text, expected] of cases) assertEquals(parseDart(text), { ok: true, value: expected });
});

Deno.test("parseDart refuses fields that do not exist", () => {
  for (const text of ["T25", "21", "D0", "X5", "", "T"]) assertEquals(parseDart(text).ok, false, text);
});

Deno.test("parseVisit reads totals and dart lists", () => {
  assertEquals(darts("60"), total(60));
  assertEquals(darts(" T20 + 20 + 5 "), {
    kind: "darts",
    darts: [{ segment: 20, multiplier: 3 }, { segment: 20, multiplier: 1 }, { segment: 5, multiplier: 1 }],
  });
  assertEquals(darts("D16"), { kind: "darts", darts: [{ segment: 16, multiplier: 2 }] });
});

Deno.test("parseVisit refuses impossible input", () => {
  for (const text of ["", "179", "181", "20+20+20+20", "T20+", "abc"]) {
    assertEquals(parseVisit(text).ok, false, text);
  }
  assertEquals(parseVisit("180").ok, true);
  assertEquals(parseVisit("0").ok, true);
});

Deno.test("scoreVisit: single out", () => {
  const rules = { remaining: 41, doubleOut: false };
  assertEquals(scoreVisit(darts("20+5+1"), rules), { kind: "scored", points: 26, darts: 3 });
  assertEquals(scoreVisit(darts("T20"), rules), { kind: "bust", points: 0, darts: 1 });
  assertEquals(scoreVisit(darts("20+20+T20"), rules), { kind: "bust", points: 0, darts: 3 });
  assertEquals(scoreVisit(darts("1+T20+20"), rules), { kind: "bust", points: 0, darts: 2 });
  assertEquals(scoreVisit(darts("20+1+20"), rules), { kind: "checkout", points: 41, darts: 3 });
  assertEquals(scoreVisit(darts("T13+2"), rules), { kind: "checkout", points: 41, darts: 2 });
  assertEquals(scoreVisit(darts("T13+2+20"), rules), { kind: "checkout", points: 41, darts: 2 });
  assertEquals(scoreVisit(total(26), rules), { kind: "scored", points: 26, darts: 3 });
  assertEquals(scoreVisit(total(41, 2), rules), { kind: "checkout", points: 41, darts: 2 });
  assertEquals(scoreVisit(total(60), rules), { kind: "bust", points: 0, darts: 3 });
});

Deno.test("scoreVisit: double out", () => {
  const rules = { remaining: 40, doubleOut: true };
  assertEquals(scoreVisit(darts("D20"), rules), { kind: "checkout", points: 40, darts: 1 });
  assertEquals(scoreVisit(darts("20+20"), rules), { kind: "bust", points: 0, darts: 2 });
  assertEquals(scoreVisit(darts("T13"), rules), { kind: "bust", points: 0, darts: 1 });
  assertEquals(scoreVisit(darts("19+1"), rules), { kind: "scored", points: 20, darts: 3 });
  assertEquals(scoreVisit(darts("Bull"), { remaining: 50, doubleOut: true }), {
    kind: "checkout",
    points: 50,
    darts: 1,
  });
  assertEquals(scoreVisit(total(40, 1, true), rules), { kind: "checkout", points: 40, darts: 1 });
  assertEquals(scoreVisit(total(40, 1, false), rules), { kind: "bust", points: 0, darts: 1 });
  assertEquals(scoreVisit(total(39), rules), { kind: "bust", points: 0, darts: 3 });
});

Deno.test("checkoutError checks totals that end the game", () => {
  const single = { remaining: 61, doubleOut: false };
  assertEquals(checkoutError(total(61, 1), single), "61 kann man nicht mit einem Dart auschecken.");
  assertEquals(checkoutError(total(61, 2), single), null);
  assertEquals(checkoutError(total(60, 1), single), null); // not a checkout
  const double = { remaining: 41, doubleOut: true };
  assertEquals(checkoutError(total(41, 1, true), double), "41 kann man nicht mit einem Dart auschecken.");
  assertEquals(checkoutError(total(41, 2, true), double), null);
  assertEquals(checkoutError(total(170, 3, true), { remaining: 170, doubleOut: true }), null);
  assertEquals(
    checkoutError(total(171, 3, true), { remaining: 171, doubleOut: true }),
    "171 kann man nicht mit 3 Darts auschecken.",
  );
});

Deno.test("canCheckOut knows which rests three darts can finish", () => {
  assertEquals(canCheckOut({ remaining: 180, doubleOut: false }), true);
  assertEquals(canCheckOut({ remaining: 169, doubleOut: false }), false);
  assertEquals(canCheckOut({ remaining: 170, doubleOut: true }), true);
  assertEquals(canCheckOut({ remaining: 169, doubleOut: true }), false);
  assertEquals(canCheckOut({ remaining: 159, doubleOut: true }), false);
  assertEquals(canCheckOut({ remaining: 1, doubleOut: true }), false);
  assertEquals(canCheckOut({ remaining: 1, doubleOut: false }), true);
});

Deno.test("formatDart gives short labels", () => {
  assertEquals(formatDart({ segment: 20, multiplier: 3 }), "T20");
  assertEquals(formatDart({ segment: 25, multiplier: 2 }), "Bull");
  assertEquals(formatDart({ segment: 0, multiplier: 1 }), "0");
});
