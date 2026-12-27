# Familien-Darts

Our family plays a darts tournament that runs over many evenings. We throw about three games a day, every game
gives points for the places, and the tournament goes on until we decide it is over. Keeping score on paper
means subtracting under pressure, arguing over who throws first, and losing track of who actually checks out
well.

Familien-Darts is a small web app for exactly that. It runs on one laptop or tablet next to the board, counts
down every game, works out the throw order, keeps the tournament table, and collects statistics for each
player. It is private: one shared password locks the whole site.

Ready to try it? Jump to the [installation instructions](#installation).

## Features

### Playing a game

- All players side by side, with a keypad below: one button per field (1 to 20, 25, 0) and a red delete key.
- A tap on a field is the single. Dragging its key, as on an iPad keyboard, is the double (down) or the triple
  (up).
- The game screen goes fullscreen on the first tap, and a button switches it off and on. Safari on the iPad
  ends fullscreen on every swipe down, so there you share the page, choose "Zum Home-Bildschirm" and open the
  app from the Home Screen, where it runs without Safari's bars.
- The game screen never scrolls: scores and keys share the height of the screen, on a tablet, laptop or phone.
- Each card keeps the darts and points of the player's last visit, muted, until it is the player's turn again;
  a bust stands out in orange.
- Every tap is stored as one dart and the scores update at once, without reloading the page. A visit ends by
  itself after the third dart, a checkout or a bust.
- A click on every press, a sad trombone on a bust and a fanfare on a checkout, and a German announcer that
  calls out the points of any other visit (the "Ton ist an" button switches all of it off). The sounds are WAV
  files built with ffmpeg by `scripts/make-sounds.sh`; the announcer's calls are an old German darts caller
  made with Qwen3-TTS (Apache-2.0), built by `scripts/make-announcer.py`. Quick taps such as 15, 15, 15 all
  count, and a double tap never zooms on an iPad.
- Any start score from 2 to 9999 (301 and 501 one tap away), with single out or double out per game.
- The game runs until one player is left, who takes last place. Places give 5, 3, 2 and 1 points; fifth place
  and below give none.
- Undo for the last dart, also right after a game has ended, so a wrong checkout can be fixed.

### Tournament

- Throw order by the family rules: random for the first game, the last game reversed later the same day, and
  the tournament table reversed on the first game of a new day. Ties stay random, and the order can be changed
  by hand before the start.
- Start points carry over a tournament that began on paper.
- Every player gets a fixed color by itself, shown next to the name on every page. The first eight players all
  differ, also for people with red-green color blindness.
- Players can be added, renamed and set inactive at any time; old games and stats stay intact.
- A history of every game with each visit, round by round, and an archive of ended tournaments.
- Friendly games (Freundschaftsspiele), with or without a running tournament: they play like any game but give
  no points, leave the table and the throw order alone, and are numbered on their own.

### Statistics

- Three-dart average, overall and per playing day, and highest visit, visits of 100+, 140+ and 180.
- Checkout rate for eight ranges of the rest, from 1 to 20 up to 101 to 180, and the score up to which a
  player checks out reliably (at least 50 percent from three attempts, in every range below as well).
- Hits per field on a heat map of the board, with the most frequent fields listed.
- The player page filters three ways: time (this tournament or all time), games (all, only tournament or only
  friendly games), and single out or double out. The table never includes friendly games; the player list
  does.

### Data

- Every dart is saved on its own row, with its field and the time it was thrown, so each game can be replayed
  dart by dart.
- Settings offers every dart of every game as a CSV download (tournament, game, day, player, visit, dart,
  field, points, the visit's result, the time, and whether it was a friendly game).
- The database schema is versioned. At start the app runs any migrations the database has not had yet, each in
  a transaction, so an update keeps all data.

### Security and quality

- One shared password, stored as a PBKDF2 hash with 600,000 iterations, and changeable in the app.
- The unlock cookie (HttpOnly, SameSite=Lax, Secure behind HTTPS) ends one hour after the last action.
  Changing the password signs out every other device.
- Form posts from other sites are refused (CSRF check on the Origin header).
- 36 tests cover the scoring rules, the throw order, the table, the statistics, the database migrations and
  whole request flows.

## Tech stack

```mermaid
flowchart LR
  tablet["Tablet or laptop<br/>browser"] -->|HTTPS| caddy["Caddy<br/>reverse proxy"]
  caddy -->|HTTP, 127.0.0.1:8000| app
  subgraph container["Docker container"]
    app["Hono app<br/>pages and form posts"] --> domain["Game logic<br/>scoring, order, table, stats"]
    app --> store["Store<br/>node:sqlite"]
  end
  store --> db[("SQLite file<br/>in a Docker volume")]
  tablet -.->|"game.js"| client["Game screen script<br/>same scoring code"]
  client --> domain
```

The database stores only what happened: players, games and every visit. Remaining scores, places, points and
statistics are always computed again from the visits by a pure scoring core, which the game screen reuses in
the browser to score darts as they are tapped.

The app is written in TypeScript and runs on [Deno](https://deno.com/) 2.9. It has one runtime dependency:

- [Hono](https://hono.dev/) for routing, cookies, the CSRF check and server-side JSX pages.
- SQLite through Deno's built-in [`node:sqlite`](https://docs.deno.com/api/node/sqlite/) module.
- Web Crypto for password hashing.

To run the checks and tests with Deno installed:

```sh
deno task check   # format, lint and type check
deno task test
deno task dev     # local server on http://localhost:8000
```

## Roadmap

There are no planned features yet. Ideas are welcome as issues.

## Installation

You need a server with Docker (with Compose) and [Caddy](https://caddyserver.com/).

### Quick start

```sh
git clone https://github.com/vdTwer/dartsfm.git
cd dartsfm
docker compose up -d
```

The app now listens on `127.0.0.1:8000`, reachable only from the server itself. The first password is `darts`,
and the app reminds you on every page to change it under Einstellungen.

### Caddy

Add an entry like the one in [`Caddyfile.example`](Caddyfile.example) to your Caddyfile and reload Caddy:

```caddyfile
darts.example.com {
	reverse_proxy 127.0.0.1:8000
}
```

Caddy gets the HTTPS certificate and passes the host on, which the app needs for its CSRF check. If Caddy runs
in a container itself, attach both containers to a shared Docker network and point `reverse_proxy` at
`darts:8000`.

### Configuration

Nothing needs configuring. To change a default, put the variable in a `.env` file next to `compose.yaml` and
run `docker compose up -d` again.

| Variable         | Default         | Meaning                                                                         |
| ---------------- | --------------- | ------------------------------------------------------------------------------- |
| `DARTS_PASSWORD` | `darts`         | The first password. Used only while none is stored; later change it in the app. |
| `DARTS_TIMEZONE` | `Europe/Berlin` | The time zone that decides when a new playing day starts.                       |
| `DARTS_PORT`     | `8000`          | The port on `127.0.0.1` that Caddy connects to.                                 |

### Updates

```sh
git pull
docker compose up -d --build
```

The app updates its database by itself when it starts. An older app refuses to open a database that a newer
one has updated, so take a backup before going back to an older version.

### Backups

All data lives in one SQLite file in the Docker volume `dartsfm_darts-data`. To save a consistent copy while
the app runs:

```sh
docker compose exec darts deno eval "import { DatabaseSync } from 'node:sqlite'; new DatabaseSync('/data/darts.db').exec(\"vacuum into '/data/backup.db'\")"
docker compose cp darts:/data/backup.db ./darts-backup.db
docker compose exec darts rm /data/backup.db
```

To restore `darts-backup.db` from the current folder, then restart the app:

```sh
docker compose cp ./darts-backup.db darts:/data/restore.db
docker compose exec darts deno eval "import { backup, DatabaseSync } from 'node:sqlite'; await backup(new DatabaseSync('/data/restore.db'), '/data/darts.db')"
docker compose exec darts rm /data/restore.db
docker compose restart
```

### Forgotten password

This removes the stored password, so the next start uses `DARTS_PASSWORD` again, or `darts`:

```sh
docker compose exec darts deno eval "import { DatabaseSync } from 'node:sqlite'; new DatabaseSync('/data/darts.db').exec(\"delete from settings where key like 'password%'\")"
docker compose restart
```

## License

[MIT](LICENSE)
