# Holly Jolly Havoc: multiplayer server

A small Cloudflare Worker that runs the online lobbies. The game page stays on
GitHub Pages; this server only hands out lobby codes, keeps the public lobby
list, and relays messages between players. The game itself runs in the
host's browser.

- One **Lobby** Durable Object per lobby code: settings, player list, message relay.
- One **Directory** Durable Object: the list of public lobbies.

## Deploy (about 5 minutes)

You need Node.js 18+ and a free Cloudflare account.

```sh
cd holly-jolly-havoc/server
npm install
npx wrangler login      # opens a browser to sign in to Cloudflare
npx wrangler deploy
```

`wrangler deploy` prints a URL like
`https://holly-jolly-havoc.<your-subdomain>.workers.dev`. Paste it into
`DEPLOYED` in [`../js/net-config.js`](../js/net-config.js), then commit and
push so GitHub Pages serves the updated file.

Open `https://<your-worker-url>/` in a browser: it should say
`{"ok":true,"service":"holly-jolly-havoc"}`.

## Run locally

```sh
npm run dev             # http://127.0.0.1:8787
```

When the game is opened from `localhost`, it uses `http://127.0.0.1:8787`
automatically. Any page can also point somewhere else with
`?server=https://...` in the URL.

## Cost

The free Workers plan covers casual play. Each player sends about 15 messages
a second while in a game, and Cloudflare counts 20 incoming WebSocket messages
as one request. A 4-player game therefore uses roughly 11,000 of the free
plan's 100,000 daily requests per hour, so about 9 hours of 4-player play a day
(more with fewer players). Idle lobbies cost nothing. These figures are
estimates; check Cloudflare's Durable Objects pricing page for the current
free-plan limits.

## Routes

| Route | What it does |
|---|---|
| `GET /api/lobbies` | Public lobbies (title, host, players, difficulty, in lobby or in game) |
| `GET /api/new` | A free 5-character lobby code |
| `GET /api/lobby/:code` (WebSocket) | Join a lobby. Query: `name`, and to create one `create=1&title=&public=1&difficulty=` |
