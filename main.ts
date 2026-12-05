/**
 * Starts the server.
 *
 * Environment:
 * - `DARTS_DB`: path of the SQLite file (default `data/darts.db`).
 * - `DARTS_PASSWORD`: the first password, used only while none is stored.
 * - `DARTS_TIMEZONE`: when a new playing day starts (default `Europe/Berlin`).
 * - `PORT`: default 8000.
 *
 * @module
 */

import { createApp, ensurePassword } from "./src/app.tsx";
import { Store } from "./src/store.ts";

const dbPath = Deno.env.get("DARTS_DB") ?? "data/darts.db";
const timeZone = Deno.env.get("DARTS_TIMEZONE") ?? "Europe/Berlin";
const port = Number(Deno.env.get("PORT") ?? 8000);

// Fail at start, not at the first request, when the time zone is wrong.
new Intl.DateTimeFormat("de-DE", { timeZone });

await Deno.mkdir(dbPath.substring(0, dbPath.lastIndexOf("/")) || ".", { recursive: true });
const store = new Store(dbPath);
await ensurePassword(store, Deno.env.get("DARTS_PASSWORD"));

Deno.serve({ port }, createApp({ store, timeZone }).fetch);
