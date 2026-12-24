import { pointsForPlace, type ScoredVisit } from "../domain/game.ts";
import { ORDER_RULE_LABELS } from "../domain/order.ts";
import { threeDartAverage } from "../domain/standings.ts";
import type { ReplayedGame } from "../tournament.ts";
import { formatAverage, formatCount, formatDay, formatGameName, formatRules } from "./format.ts";
import { Page } from "./layout.tsx";
import { PlayerName } from "./player_name.tsx";

/** A finished game: places, points and every visit. */
export function GameDetailPage(props: {
  game: ReplayedGame;
  names: ReadonlyMap<number, string>;
  /** Whether undo may reopen the game: the latest of its kind, with no other game open. */
  mayReopen: boolean;
}) {
  const { stored, state } = props.game;
  const friendly = stored.tournamentId === null;
  const name = formatGameName(stored);
  const winner = props.names.get(state.placings[0]);
  const byPlace = [...state.players].sort((a, b) => (a.place ?? 0) - (b.place ?? 0));
  const rounds = visitRounds(state.visits, stored.order);

  return (
    <Page title={name} section="history">
      <div class="head">
        <div class="stack">
          <a class="small" href={`/games?tournament=${stored.tournamentId ?? "friendly"}`}>← Verlauf</a>
          <span class="eyebrow">
            {name} · {formatDay(stored.day)} · {formatRules(stored.rules)}
          </span>
          <h1>{winner} gewinnt.</h1>
          <span class="muted small">Reihenfolge: {ORDER_RULE_LABELS[stored.orderRule]}</span>
        </div>
        {props.mayReopen && (
          <div class="row">
            <form method="post" action={`/games/${stored.id}/undo`}>
              <button class="button" type="submit">Letzten Wurf rückgängig</button>
            </form>
            <a class="button primary" href={friendly ? "/games/new?friendly=1" : "/games/new"}>
              Nächstes Spiel
            </a>
          </div>
        )}
      </div>
      <div class="grid4">
        {byPlace.map((player) => {
          const checkout = state.visits.find((v) =>
            v.playerId === player.playerId && v.outcome.kind === "checkout"
          );
          return (
            <div class="card" style="gap: 6px; padding: 18px">
              <span class={player.place === 1 ? "chip first" : "chip"} style="align-self: flex-start">
                {player.place}. Platz{!friendly && ` · +${pointsForPlace(player.place ?? 0)}`}
              </span>
              <strong style="font-size: 20px">
                <PlayerName id={player.playerId} name={props.names.get(player.playerId)} />
              </strong>
              <span class="muted small">
                Ø {formatAverage(threeDartAverage(player.pointsScored, player.dartsThrown))} ·{" "}
                {formatCount(player.dartsThrown, "Dart", "Darts")} ·{" "}
                {checkout ? `Checkout ${checkout.outcome.points}` : `Rest ${player.remaining}`}
              </span>
            </div>
          );
        })}
      </div>
      <section class="card flush">
        <div class="card-head">
          <h2>Aufnahmen</h2>
          <span class="muted small">Geworfen, darunter der Rest</span>
        </div>
        <div class="scroll">
          <table>
            <thead>
              <tr>
                <th>Runde</th>
                {stored.order.map((id) => (
                  <th>
                    <PlayerName id={id} name={props.names.get(id)} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rounds.map((round, index) => (
                <tr>
                  <td class="muted">{index + 1}</td>
                  {round.map((visit) => <td>{visit && <VisitCell visit={visit} />}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </Page>
  );
}

function VisitCell(props: { visit: ScoredVisit }) {
  const { outcome, remainingBefore } = props.visit;
  if (outcome.kind === "bust") {
    return <span class="chip warn">Bust · {remainingBefore}</span>;
  }
  if (outcome.kind === "checkout") {
    return <span class="chip good">{outcome.points} · Checkout</span>;
  }
  return (
    <span>
      <strong>{outcome.points}</strong> <span class="muted">{remainingBefore - outcome.points}</span>
    </span>
  );
}

/** Visits laid out as rows of one round each, columns in throw order. */
function visitRounds(visits: readonly ScoredVisit[], order: readonly number[]): (ScoredVisit | null)[][] {
  const perPlayer = order.map((id) => visits.filter((v) => v.playerId === id));
  const roundCount = Math.max(0, ...perPlayer.map((list) => list.length));
  return Array.from({ length: roundCount }, (_, round) => perPlayer.map((list) => list.at(round) ?? null));
}
