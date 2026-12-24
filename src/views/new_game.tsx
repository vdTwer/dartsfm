import { ORDER_RULE_LABELS, type OrderRule } from "../domain/order.ts";
import type { Player } from "../store.ts";
import { Page } from "./layout.tsx";
import { PlayerName } from "./player_name.tsx";

/** The choices on the new-game page, as the form sends them. */
export interface NewGameChoices {
  readonly selected: ReadonlySet<number>;
  readonly start: "301" | "501" | "other";
  /** The score used when `start` is `other`. */
  readonly custom: number;
  readonly doubleOut: boolean;
  /** A friendly game (Freundschaftsspiel) counts for no tournament. */
  readonly friendly: boolean;
  /** Throw order of the selected players. */
  readonly order: readonly number[];
  readonly rule: OrderRule;
}

/** The form's fields as URL parameters, so a link can reload the page with a changed order. */
export function choicesToQuery(choices: NewGameChoices): URLSearchParams {
  const query = new URLSearchParams({ form: "1" });
  for (const id of choices.selected) query.append("p", String(id));
  query.set("start", choices.start);
  query.set("custom", String(choices.custom));
  query.set("out", choices.doubleOut ? "double" : "single");
  if (choices.friendly) query.set("friendly", "1");
  query.set("order", choices.order.join(","));
  query.set("rule", choices.rule);
  return query;
}

/**
 * Pick players, score and checkout rule, and check the throw order.
 *
 * The page is a GET form that reloads itself on every change, so the
 * proposed order always fits the chosen players. "Spiel starten" posts the
 * same fields.
 */
export function NewGamePage(props: {
  /** What the game is, such as `Winter · Spiel 4` or `Freundschaftsspiel 2`. */
  title: string;
  players: readonly Player[];
  choices: NewGameChoices;
  error?: string;
}) {
  const { choices } = props;
  const names = new Map(props.players.map((p) => [p.id, p.name]));
  const autoSubmit = "this.form.requestSubmit()";
  const moved = (from: number, to: number) => {
    const order = [...choices.order];
    [order[from], order[to]] = [order[to], order[from]];
    return `/games/new?${choicesToQuery({ ...choices, order, rule: "manual" })}`;
  };

  return (
    <Page title="Neues Spiel">
      <div class="stack">
        <span class="eyebrow">{props.title}</span>
        <h1>{choices.friendly ? "Neues Freundschaftsspiel" : "Neues Spiel"}</h1>
      </div>
      {props.error && <p class="notice bad" role="alert">{props.error}</p>}
      <form method="get" action="/games/new" class="split">
        <input type="hidden" name="form" value="1" />
        <input type="hidden" name="order" value={choices.order.join(",")} />
        <input type="hidden" name="rule" value={choices.rule} />
        {choices.friendly && <input type="hidden" name="friendly" value="1" />}
        <section class="card side">
          <fieldset>
            <legend>Wer spielt mit?</legend>
            <div class="choices">
              {props.players.map((player) => (
                <label class="choice">
                  <input
                    type="checkbox"
                    name="p"
                    value={String(player.id)}
                    checked={choices.selected.has(player.id)}
                    onchange={autoSubmit}
                  />
                  <span>
                    <PlayerName id={player.id} name={player.name} />
                  </span>
                </label>
              ))}
            </div>
            {props.players.length < 2 && (
              <p class="muted small">
                Für ein Spiel braucht es mindestens zwei aktive Spieler.{" "}
                <a href="/players">Spieler verwalten</a>
              </p>
            )}
          </fieldset>
          <fieldset>
            <legend>Startpunktzahl</legend>
            <div class="choices">
              {(["301", "501", "other"] as const).map((value) => (
                <label class="choice">
                  <input
                    type="radio"
                    name="start"
                    value={value}
                    checked={choices.start === value}
                    onchange={autoSubmit}
                  />
                  <span>{value === "other" ? "Andere" : value}</span>
                </label>
              ))}
            </div>
            {choices.start === "other" && (
              <div class="row">
                <label for="custom">Punkte</label>
                <input
                  id="custom"
                  name="custom"
                  type="number"
                  min="2"
                  max="9999"
                  step="1"
                  value={String(choices.custom)}
                />
              </div>
            )}
            {choices.start !== "other" && (
              <input
                type="hidden"
                name="custom"
                value={String(choices.custom)}
              />
            )}
          </fieldset>
          <fieldset>
            <legend>Auschecken</legend>
            <div class="choices">
              <label class="choice">
                <input
                  type="radio"
                  name="out"
                  value="single"
                  checked={!choices.doubleOut}
                  onchange={autoSubmit}
                />
                <span>Single Out</span>
              </label>
              <label class="choice">
                <input
                  type="radio"
                  name="out"
                  value="double"
                  checked={choices.doubleOut}
                  onchange={autoSubmit}
                />
                <span>Double Out</span>
              </label>
            </div>
            <p class="muted small">
              {choices.doubleOut
                ? "Der letzte Dart muss ein Doppel oder das Bull sein. Ein Rest von 1 ist ein Bust."
                : "Jedes Feld darf das Spiel beenden."}
            </p>
          </fieldset>
        </section>
        <section class="card main">
          <div class="card-head">
            <h2>Wurfreihenfolge</h2>
            <span class={choices.rule === "manual" ? "chip warn" : "chip good"}>
              {ORDER_RULE_LABELS[choices.rule]}
            </span>
          </div>
          {choices.order.length === 0 && <p class="muted">Wähle mindestens zwei Spieler.</p>}
          <ol class="order-list">
            {choices.order.map((id, index) => (
              <li>
                <span class="num muted">{index + 1}</span>
                <span class="name">
                  <PlayerName id={id} name={names.get(id)} />
                </span>
                {index > 0
                  ? (
                    <a
                      class="button icon-button"
                      href={moved(index, index - 1)}
                      aria-label={`${names.get(id)} nach oben`}
                    >
                      ↑
                    </a>
                  )
                  : <span class="icon-button" aria-hidden="true" />}
                {index < choices.order.length - 1
                  ? (
                    <a
                      class="button icon-button"
                      href={moved(index, index + 1)}
                      aria-label={`${names.get(id)} nach unten`}
                    >
                      ↓
                    </a>
                  )
                  : <span class="icon-button" aria-hidden="true" />}
              </li>
            ))}
          </ol>
          <p class="muted small">
            {choices.friendly
              ? "Ein Freundschaftsspiel zählt nicht fürs Turnier. Die Pfeile ändern die Reihenfolge."
              : "Wer hinten liegt, wirft zuerst. Die Pfeile ändern die Reihenfolge nur für dieses Spiel."}
          </p>
          <button
            class="button primary wide"
            type="submit"
            formmethod="post"
            formaction="/games"
            disabled={choices.order.length < 2}
          >
            Spiel starten
          </button>
        </section>
      </form>
    </Page>
  );
}
