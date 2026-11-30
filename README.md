<p align="center">
  <img src="public/favicon.svg" width="72" alt="" />
</p>

<h1 align="center">Aimable</h1>
<p align="center"><em>A personal Valorant coach: it analyses your ranked games round by round and tells you what to fix.</em></p>

---

Aimable compares every stat with the other nine players in your own games, so the benchmark is
always your rank. It only reads match history (through the HenrikDev API) and never touches the
game client.

## Features

- **Coach**: your three biggest weaknesses with evidence and concrete actions, a short game plan for
  your next session, goals you can track over your next games, and your strengths.
- **Deep dive**: ~30 stats vs your lobbies (opening duels, trades, isolated deaths, post-plant,
  retakes, economy, utility per agent, clutches), a form chart, death spots by map callout with a
  death map, maps, agents, session length and tilt, solo vs party, weapons.
- **Match review**: every round with coach notes, plus a **2D round viewer**: minimap with each
  player's position, view direction, kill lines and the spike, step by step through the kills.
- **History**: rank over time and stats by month, season, agent and map for up to 1000 games.
- **Data**: sync new games, load older ones (200+), long-term history, backup download/upload.
- **Private**: a password login protects everything, including the API key, which never reaches the browser.

## Deploy with Portainer

The image is built automatically by GitHub Actions and published to
`ghcr.io/aitaneuh/aimable:latest` (amd64 and arm64).

1. Get a free API key from the [HenrikDev dashboard](https://api.henrikdev.xyz/dashboard/).
2. In Portainer: **Stacks → Add stack**, name it `aimable`, and either
   - paste [`docker-compose.yml`](docker-compose.yml) into the web editor, or
   - choose **Repository** with `https://github.com/Aitaneuh/aimable` and compose path `docker-compose.yml`.
3. Under **Environment variables** add:

   | Variable | Required | Description |
   | --- | --- | --- |
   | `APP_PASSWORD` | yes | Password for the login page. Use a long one. |
   | `HENRIK_API_KEY` | yes | Your HenrikDev key. |
   | `AIMABLE_PORT` | no | Port on your server (default `8080`). Set it if 8080 is already used, e.g. `8090`. |
   | `TRUST_PROXY` | no | `true` if a reverse proxy sits in front (uses `X-Forwarded-For` for login rate limiting). |
   | `COOKIE_SECURE` | no | `auto` (default), `true` or `false`. |
   | `SESSION_DAYS` | no | How long a login lasts (default `30`). |
   | `SESSION_SECRET` | no | Fixed cookie-signing secret. By default one is generated and kept in the data volume. |

4. **Deploy the stack**, then open `http://<server>:8080`.

Data (games, history, profile, goals) lives in an SQLite database in the `aimable-data` volume,
so it survives updates. To update: **Stacks → aimable → Pull and redeploy**.

> If you expose it to the internet, put it behind HTTPS (Nginx Proxy Manager, Traefik, Caddy…)
> and set `TRUST_PROXY=true`. Changing `APP_PASSWORD` logs out every session.

### Without Portainer

```bash
APP_PASSWORD=... HENRIK_API_KEY=... docker compose up -d
```

## Security

- Every `/api` route except login requires a session cookie (HttpOnly, SameSite=Strict, signed with HMAC).
- The HenrikDev key stays on the server; the browser only talks to the Aimable server.
- Login is rate limited: 10 failures per IP and 50 in total per 15 minutes.
- Strict security headers (CSP, no framing, nosniff), and the container runs as a non-root user.

## Development

Requires Node 22.13+ (uses the built-in `node:sqlite`).

```bash
npm install
cp .env.local.example .env.local   # set APP_PASSWORD and HENRIK_API_KEY
npm run dev                        # API server on :8787 + Vite on :5173
npm test
```

| Path | What it is |
| --- | --- |
| `server/server.mjs` | Zero-dependency Node server: static site, login, SQLite storage, HenrikDev proxy |
| `src/analysis/` | Round facts, metrics, coach rules, replay timeline |
| `src/pages/` | Coach, Deep dive, Match review, History, Data, Login |
| `src/ui/` | Round viewer, death map, rank badges, logo, theme |

## Credits

Match data: [HenrikDev unofficial Valorant API](https://github.com/Henrik-3/unofficial-valorant-api).
Map, agent and rank images: [valorant-api.com](https://valorant-api.com).
Aimable is not affiliated with or endorsed by Riot Games.
