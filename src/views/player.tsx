import { allDarts, formatDart } from "../domain/darts.ts";
import { MIN_ATTEMPTS, type PlayerStats, RELIABLE_RATE } from "../domain/stats.ts";
import type { StandingRow } from "../domain/standings.ts";
import type { Player } from "../store.ts";
import { HeatBoard } from "./board.tsx";
import { formatAverage, formatCount, formatPercent, formatShortDay } from "./format.ts";
import { Page } from "./layout.tsx";
import { PlayerName } from "./player_name.tsx";

/** Which games the statistics cover. */
export interface StatsFilter {
  /**
   * `tournament`: while the running (or else the latest) tournament lasts:
   * its games, and friendly games started meanwhile. `all`: any time.
   */
  readonly time: "tournament" | "all";
  /** Tournament games, friendly games (Freundschaftsspiele), or both. */
  readonly games: "all" | "tournament" | "friendly";
  readonly out: "all" | "single" | "double";
}

/** One player's statistics. */
export function PlayerPage(props: {
  player: Player;
  stats: PlayerStats;
  filter: StatsFilter;
  /** The player's line in the running tournament, if any. */
  standing: { row: StandingRow; tournamentName: string } | null;
}) {
  const { player, stats, filter } = props;
  const link = (change: Partial<StatsFilter>) => {
    const next = { ...filter, ...change };
    return `/players/${player.id}?time=${next.time}&games=${next.games}&out=${next.out}`;
  };
  const times: [StatsFilter["time"], string][] = [["tournament", "Dieses Turnier"], ["all", "Gesamt"]];
  const kinds: [StatsFilter["games"], string][] = [
    ["all", "Alle Spiele"],
    ["tournament", "Nur Turnier"],
    ["friendly", "Nur Freundschaftsspiele"],
  ];
  const outs: [StatsFilter["out"], string][] = [["all", "Alle"], ["single", "Single Out"], [
    "double",
    "Double Out",
  ]];

  return (
    <Page title={player.name} section="players">
      <div class="head">
        <div class="stack">
          <a class="small" href="/players">← Spieler</a>
          <h1>
            <PlayerName id={player.id} name={player.name} />
          </h1>
          {props.standing && (
            <span class="muted">
              {props.standing.row.place}. Platz im {props.standing.tournamentName} ·{" "}
              {props.standing.row.points} Punkte{props.standing.row.startPoints !== 0 &&
                `, davon ${props.standing.row.startPoints} Startpunkte`}
            </span>
          )}
        </div>
        <div class="row">
          <nav class="segmented" aria-label="Zeitraum">
            {times.map(([value, label]) => (
              <a href={link({ time: value })} aria-current={filter.time === value ? "true" : undefined}>
                {label}
              </a>
            ))}
          </nav>
          <nav class="segmented" aria-label="Turnier oder Freundschaftsspiel">
            {kinds.map(([value, label]) => (
              <a href={link({ games: value })} aria-current={filter.games === value ? "true" : undefined}>
                {label}
              </a>
            ))}
          </nav>
          <nav class="segmented" aria-label="Auschecken">
            {outs.map(([value, label]) => (
              <a href={link({ out: value })} aria-current={filter.out === value ? "true" : undefined}>
                {label}
              </a>
            ))}
          </nav>
        </div>
      </div>

      {stats.games === 0 && <p class="notice warn">In dieser Auswahl gibt es noch kein beendetes Spiel.</p>}

      <div class="grid4">
        <Kpi
          label="Ø 3 Darts"
          value={formatAverage(stats.average)}
          note={formatCount(stats.dartsThrown, "Dart", "Darts")}
        />
        <Kpi label="Siege" value={String(stats.wins)} note={`von ${stats.games} Spielen`} />
        <Kpi
          label="Höchste Aufnahme"
          value={stats.highestVisit === null ? "–" : String(stats.highestVisit)}
        />
        <Kpi
          label="Höchster Checkout"
          value={stats.highestCheckout === null ? "–" : String(stats.highestCheckout)}
        />
      </div>

      <section class="card">
        <div class="stack" style="gap: 4px">
          <h2>
            {stats.reliableUpTo === null
              ? "Noch kein sicherer Checkout-Bereich."
              : `${player.name} checkt sicher bis ${stats.reliableUpTo}.`}
          </h2>
          <span class="muted small">
            Anteil der Aufnahmen, die vom jeweiligen Rest aus das Spiel beenden. Es zählen nur Reste, die mit
            drei Darts machbar sind. Sicher heißt: mindestens {formatPercent(RELIABLE_RATE)} bei mindestens
            {" "}
            {MIN_ATTEMPTS} Versuchen, auch in allen Bereichen darunter.
          </span>
        </div>
        {stats.checkoutRanges.map((range) => {
          const share = range.attempts === 0 ? 0 : range.checkouts / range.attempts;
          const strong = range.attempts >= MIN_ATTEMPTS && share >= RELIABLE_RATE;
          return (
            <div class="bar-row">
              <span class="num">{range.from}–{range.to}</span>
              <div class="bar-track">
                <div
                  class={strong ? "bar-fill strong" : "bar-fill"}
                  style={`width: ${Math.max(share * 100, 1)}%`}
                />
                <div class="bar-mark" />
              </div>
              <span>
                <strong>{range.attempts === 0 ? "–" : formatPercent(share)}</strong>{" "}
                <span class="muted small">{range.checkouts} von {range.attempts}</span>
              </span>
            </div>
          );
        })}
      </section>

      <section class="card">
        <div class="stack" style="gap: 4px">
          <h2>Treffer pro Feld</h2>
          <span class="muted small">
            {stats.dartsWithField} einzeln eingegebene Darts. Als Summe eingegebene Aufnahmen fehlen hier.
          </span>
        </div>
        <div class="split" style="align-items: center">
          <div class="main" style="flex-basis: 320px; max-width: 460px">
            <HeatBoard hits={stats.fieldHits} />
          </div>
          <div class="side stack">
            <h3>Häufigste Felder</h3>
            <TopFields hits={stats.fieldHits} total={stats.dartsWithField} />
          </div>
        </div>
      </section>

      <div class="split">
        <section class="card main" style="flex-basis: 420px">
          <h2>Schnitt pro Spieltag</h2>
          <DayChart days={stats.averageByDay} />
        </section>
        <section class="card side" style="flex-basis: 420px">
          <h2>Platzierungen und Aufnahmen</h2>
          <PlaceBar counts={stats.placeCounts} />
          <div class="grid4" style="grid-template-columns: repeat(2, minmax(0, 1fr))">
            <Tile label="Aufnahmen ab 100" value={stats.visitsOf100} />
            <Tile label="Aufnahmen ab 140" value={stats.visitsOf140} />
            <Tile label="180er" value={stats.visitsOf180} />
            <Tile label="Punkte aus Spielen" value={stats.gamePoints} />
          </div>
        </section>
      </div>
    </Page>
  );
}

function Kpi(props: { label: string; value: string; note?: string }) {
  return (
    <div class="card" style="gap: 6px; padding: 20px">
      <span class="muted small">{props.label}</span>
      <span class="num kpi">{props.value}</span>
      {props.note && <span class="muted small">{props.note}</span>}
    </div>
  );
}

function Tile(props: { label: string; value: number }) {
  return (
    <div class="tile">
      <span class="muted small">{props.label}</span>
      <span class="num" style="font-size: 26px">{props.value}</span>
    </div>
  );
}

function TopFields(props: { hits: ReadonlyMap<string, number>; total: number }) {
  // Every label once, so singles hit through the inner and outer field count together.
  const labels = [...new Set(allDarts().map(formatDart))];
  const top = labels.map((label) => [label, props.hits.get(label) ?? 0] as const)
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8);
  if (top.length === 0) return <p class="muted">Noch keine Darts.</p>;
  const most = top[0][1];
  return (
    <div class="stack">
      {top.map(([label, count]) => (
        <div class="bar-row" style="grid-template-columns: 56px minmax(0, 1fr) 90px">
          <span class="num">{label === "0" ? "Daneben" : label}</span>
          <div class="bar-track" style="height: 18px">
            <div class="bar-fill accent" style={`width: ${(count / most) * 100}%`} />
          </div>
          <span class="right">
            <strong>{count}</strong> <span class="muted small">{formatPercent(count / props.total)}</span>
          </span>
        </div>
      ))}
    </div>
  );
}

function PlaceBar(props: { counts: readonly number[] }) {
  const shades = ["#b8322a", "#d9867e", "#ecc9c4", "#ece8df"];
  const inks = ["#ffffff", "#1b1a17", "#1b1a17", "#1b1a17"];
  if (props.counts.every((count) => count === 0)) return <p class="muted">Noch keine Platzierungen.</p>;
  return (
    <div
      class="places"
      role="img"
      aria-label={props.counts.map((c, i) => `${i + 1}. Platz ${c}-mal`).join(", ")}
    >
      {props.counts.map((count, index) =>
        count > 0 && (
          <span style={`flex: ${count}; background: ${shades[index]}; color: ${inks[index]}`}>
            {index + 1}. ×{count}
          </span>
        )
      )}
    </div>
  );
}

/** A line of the three-dart average per playing day. */
function DayChart(props: { days: readonly { day: string; average: number }[] }) {
  if (props.days.length === 0) return <p class="muted">Noch keine Spieltage.</p>;
  const width = 480, height = 180, left = 40, right = 20, top = 30, bottom = 30;
  const values = props.days.map((d) => d.average);
  const low = Math.floor(Math.min(...values) - 2), high = Math.ceil(Math.max(...values) + 2);
  const x = (index: number) =>
    props.days.length === 1 ? width / 2 : left + (index * (width - left - right)) / (props.days.length - 1);
  const y = (value: number) => top + ((high - value) * (height - top - bottom)) / (high - low);
  // Show at most eight dates so the labels never overlap.
  const labelEvery = Math.ceil(props.days.length / 8);
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label="Schnitt pro Spieltag"
      style="width: 100%; height: auto"
    >
      <line x1={left} x2={width - right} y1={height - bottom} y2={height - bottom} stroke="var(--line)" />
      <polyline
        points={props.days.map((d, i) => `${x(i)},${y(d.average)}`).join(" ")}
        fill="none"
        stroke="#b8322a"
        stroke-width="3"
        stroke-linejoin="round"
      />
      {props.days.map((d, i) => (
        <g>
          <circle cx={x(i)} cy={y(d.average)} r="5" fill="#ffffff" stroke="#b8322a" stroke-width="3" />
          {props.days.length <= 12 && (
            <text
              x={x(i)}
              y={y(d.average) - 12}
              text-anchor="middle"
              font-size="13"
              font-weight="600"
              fill="currentColor"
            >
              {formatAverage(d.average)}
            </text>
          )}
          {i % labelEvery === 0 && (
            <text x={x(i)} y={height - 8} text-anchor="middle" font-size="12" fill="var(--muted)">
              {formatShortDay(d.day)}
            </text>
          )}
        </g>
      ))}
    </svg>
  );
}
