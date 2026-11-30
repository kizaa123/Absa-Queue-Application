# Absa Virtual Queue Kiosk

React kiosk + Node/Express API for branch queue management (kiosk, teller, dashboard, SMS).

## Requirements

- **Node.js 20+** ([nodejs.org](https://nodejs.org))
- Optional: **Redis** on `localhost:6379` (see [Redis](#redis-windows) on Windows)

## First-time setup

1. Open a terminal in the project folder (`Absa Virtual Queue Kios`).

2. Install dependencies:

   ```bash
   npm run install:all
   ```

3. Copy environment variables and edit as needed:

   ```bash
   copy .env.example .env
   ```

   Set `SMS_PROVIDER`, `TEXTBEE_API_KEY`, branch name, teller PIN, etc. in `.env`.

4. On Windows, if the API fails to start Redis on first run, from the `server` folder run once:

   ```bash
   cd server
   node node_modules/redis-memory-server/scripts/postinstall.js
   cd ..
   ```

## How to start the server

### Option A — API + kiosk UI together (recommended for daily use)

From the **project root**:

```bash
npm run dev
```

This starts:

| Service | URL |
|--------|-----|
| **API** (queue, SMS, WebSocket) | http://localhost:4000 |
| **Kiosk / teller / dashboard** (Vite) | http://localhost:5173 |

Open **http://localhost:5173/kiosk** for customers. The UI proxies `/api` and `/ws` to port **4000**.

Stop both with **Ctrl+C** in that terminal.

### Option B — API only

From the **project root**:

```bash
npm start
```

Or from the `server` folder:

```bash
cd server
npm start
```

The API listens on **port 4000** (or `PORT` in `.env`). You still need the client (`npm run dev --prefix client`) or a production build if you want the browser UI.

### Option C — Production-style (built client served by the API)

```bash
npm run build
npm start
```

Serve the app from the API host after the client build is in place (as on Render).

## Restart the server

Always **restart the API** after you change:

- `.env` (SMS keys, PIN, Redis URL)
- Server code under `server/src/` (for example Ghana numbers **+233** in `server/src/phone.js`)

1. In the terminal that is running the API, press **Ctrl+C**.
2. Start again with `npm start` or `npm run dev`.

If port **4000** is stuck (Windows PowerShell):

```powershell
Get-NetTCPConnection -LocalPort 4000 -ErrorAction SilentlyContinue |
  ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }
```

Then run `npm start` from the project root.

## Redis (Windows)

- With no `REDIS_URL` in `.env`, the server tries **Redis on 6379**, otherwise starts **embedded Redis** and stores data under `.data/redis`.
- For a smoother local setup on Windows, you can install [Memurai Developer](https://www.memurai.com/) or another **Redis 5+** server on port **6379**, then restart the API. (Redis 3.x does not support all commands this app uses.)
- **Production (Render):** set `REDIS_URL` on the web service (do not rely on embedded Redis).

## Quick check

```bash
curl http://localhost:4000/api/health
```

You should see `"ok": true` and the SMS provider name.

## Staff access

- **Teller / dashboard PIN:** default `2468` (`TELLER_PIN` in `.env`)
- Customer mobile numbers: Ghana format **`024 123 4567`** → stored as **`+233…`** for SMS

## Deploy

See `render.yaml` for Render (build command `npm run render:build`, set `REDIS_URL` and SMS env vars).