/**
 * The dartboard as SVG, for the hit map.
 *
 * The rings are wider than on a real board so the doubles and triples are
 * easy to see.
 *
 * @module
 */

import { type Dart, formatDart } from "../domain/darts.ts";

/** Board numbers clockwise from the top. */
const NUMBERS = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];

/** Rings from the inside out: radii and the multiplier they score. */
const RINGS: readonly { inner: number; outer: number; multiplier: 1 | 2 | 3 }[] = [
  { inner: 34, outer: 88, multiplier: 1 },
  { inner: 88, outer: 112, multiplier: 3 },
  { inner: 112, outer: 150, multiplier: 1 },
  { inner: 150, outer: 175, multiplier: 2 },
];
const OUTER_BULL = 34;
const BULL = 16;
const NUMBER_RADIUS = 188;

interface Field {
  readonly dart: Dart;
  /** SVG path of the field. */
  readonly path: string;
}

/** Every field of the board, singles twice (inner and outer). */
function fields(): Field[] {
  const result: Field[] = [];
  NUMBERS.forEach((segment, index) => {
    const start = -99 + index * 18; // 20 is centred at the top (-90°)
    for (const ring of RINGS) {
      result.push({
        dart: { segment, multiplier: ring.multiplier },
        path: sector(ring.inner, ring.outer, start, start + 18),
      });
    }
  });
  result.push({ dart: { segment: 25, multiplier: 1 }, path: ring(OUTER_BULL, BULL) });
  result.push({ dart: { segment: 25, multiplier: 2 }, path: ring(BULL, 0) });
  return result;
}

/**
 * The board shaded by how often each field was hit, darker for more.
 *
 * @param props.hits Darts per field label, as {@linkcode formatDart} writes them.
 */
export function HeatBoard(props: { hits: ReadonlyMap<string, number> }) {
  const most = Math.max(1, ...props.hits.values());
  return (
    <svg class="board" viewBox="-200 -200 400 400" role="img" aria-label="Trefferbild auf der Dartscheibe">
      <circle r="199" fill="#f5f3ee" />
      {fields().map((field) => {
        const label = formatDart(field.dart);
        const count = props.hits.get(label) ?? 0;
        // Square root so rarely hit fields still show.
        const opacity = count === 0 ? 0.04 : 0.1 + 0.9 * Math.sqrt(count / most);
        return (
          <path
            d={field.path}
            fill="#b8322a"
            fill-opacity={opacity.toFixed(3)}
            stroke="#ffffff"
            stroke-width="1"
          >
            <title>{`${label}: ${count}`}</title>
          </path>
        );
      })}
      <Numbers fill="#1b1a17" />
    </svg>
  );
}

function Numbers(props: { fill: string }) {
  return (
    <g aria-hidden="true" font-size="17" font-weight="700" text-anchor="middle" dominant-baseline="central">
      {NUMBERS.map((n, index) => {
        const angle = ((-90 + index * 18) * Math.PI) / 180;
        return (
          <text
            x={(NUMBER_RADIUS * Math.cos(angle)).toFixed(1)}
            y={(NUMBER_RADIUS * Math.sin(angle)).toFixed(1)}
            fill={props.fill}
          >
            {n}
          </text>
        );
      })}
    </g>
  );
}

function point(radius: number, degrees: number): string {
  const angle = (degrees * Math.PI) / 180;
  return `${(radius * Math.cos(angle)).toFixed(2)} ${(radius * Math.sin(angle)).toFixed(2)}`;
}

/** A ring sector between two radii and two angles (degrees, clockwise). */
function sector(inner: number, outer: number, from: number, to: number): string {
  return `M${point(outer, from)} A${outer} ${outer} 0 0 1 ${point(outer, to)} ` +
    `L${point(inner, to)} A${inner} ${inner} 0 0 0 ${point(inner, from)} Z`;
}

/** A full ring between two radii; `inner` 0 gives a disc. */
function ring(outer: number, inner: number): string {
  const circle = (r: number, sweep: 0 | 1) =>
    `M0 ${-r} A${r} ${r} 0 1 ${sweep} 0 ${r} A${r} ${r} 0 1 ${sweep} 0 ${-r} Z`;
  return inner === 0 ? circle(outer, 1) : `${circle(outer, 1)} ${circle(inner, 0)}`;
}
