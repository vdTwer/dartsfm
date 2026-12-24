/**
 * Eight colors that are easy to tell apart, also with red-green color
 * blindness and on both the light and the dark pages. The first four differ
 * most. None is close to the red that marks the current player.
 */
export const PLAYER_COLORS: readonly string[] = [
  "#1d8071", // teal
  "#f77e35", // orange
  "#2c61e6", // blue
  "#f686dd", // pink
  "#7ba3f6", // light blue
  "#a9531e", // brown
  "#ba46c5", // purple
  "#74b68d", // light green
];

/**
 * A player's color. It follows from the id, and ids count up from 1, so it
 * never changes and the first eight players all differ; then colors repeat.
 */
export function playerColor(id: number): string {
  return PLAYER_COLORS[(id - 1) % PLAYER_COLORS.length];
}

/** A player's name after a dot in the player's color. */
export function PlayerName(props: { id: number; name: string | undefined }) {
  return (
    <span class="player-tag">
      <i class="player-dot" style={`background: ${playerColor(props.id)}`} aria-hidden="true" />
      {props.name}
    </span>
  );
}
