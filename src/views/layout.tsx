import type { Child } from "hono/jsx";

/** The sections of the main navigation. */
export type Section = "overview" | "history" | "players" | "settings";

const NAV: readonly [Section, string, string][] = [
  ["overview", "/", "Übersicht"],
  ["history", "/games", "Verlauf"],
  ["players", "/players", "Spieler"],
  ["settings", "/settings", "Einstellungen"],
];

/** The page backgrounds (`--ground` in style.css), for the bar above the page. */
const LIGHT_GROUND = "#f5f3ee";
const DARK_GROUND = "#121417";

/** The HTML document around every page. */
export function Document(props: { title: string; dark?: boolean; children: Child }) {
  return (
    <html lang="de">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{props.title} · Familien-Darts</title>
        <link rel="stylesheet" href="/static/style.css" />
        <link rel="icon" href="/static/icon.svg" type="image/svg+xml" />
        {/* Opened from the Home Screen, the site runs without the browser's bars. */}
        <link rel="manifest" href="/static/app.webmanifest" />
        <link rel="apple-touch-icon" href="/static/icon-180.png" />
        <meta name="theme-color" content={props.dark ? DARK_GROUND : LIGHT_GROUND} />
      </head>
      <body class={props.dark ? "dark" : undefined}>{props.children}</body>
    </html>
  );
}

/** The target logo. */
export function Logo(props: { color?: string }) {
  const color = props.color ?? "currentColor";
  return (
    <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true">
      <circle cx="16" cy="16" r="15" fill="none" stroke={color} stroke-width="2" />
      <circle cx="16" cy="16" r="9" fill="none" stroke={color} stroke-width="2" />
      <circle cx="16" cy="16" r="3.5" fill="#c8372d" />
    </svg>
  );
}

/**
 * A light page with the top navigation.
 *
 * @param props.warning Shown above the content on every page, such as a
 *   reminder to change the default password.
 */
export function Page(
  props: { title: string; section?: Section; narrow?: boolean; warning?: string | null; children: Child },
) {
  return (
    <Document title={props.title}>
      <header class="topbar">
        <a class="brand" href="/">
          <Logo />
          Familien-Darts
        </a>
        <nav class="nav" aria-label="Hauptmenü">
          {NAV.map(([section, href, label]) => (
            <a href={href} aria-current={section === props.section ? "page" : undefined}>{label}</a>
          ))}
        </nav>
      </header>
      <main class={props.narrow ? "page narrow" : "page"}>
        {props.warning && (
          <p class="notice warn">
            {props.warning} <a href="/settings">Zu den Einstellungen</a>
          </p>
        )}
        {props.children}
      </main>
    </Document>
  );
}
