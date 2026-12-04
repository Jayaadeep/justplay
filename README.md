# Just Play

Local cricket live scoring, match centers, leaderboards, tournaments, and Moment video highlights.

## Workspaces

This repository is an npm workspace monorepo:

- **`client/`**: React 18 + Vite web application (responsive desktop dashboard, ball-by-ball scorer pad, live match center, and Moments reel viewer).
- **`server/`**: Express 5 + Mongoose + Socket.IO API server (authentication, live scoring ledger, media uploads, stats aggregation, notifications, and admin moderation).
- **`shared/`** (`@just-play/cricket`): Pure JavaScript cricket rules engine (`createGame`, `applyAction`, `replayGame`, `projectOperation`, `scoringSnapshot`, `runRates`) shared between client optimistic scoring and server validation.

## Prerequisites

- **Node.js** `>= 22.12`
- **MongoDB** replica set URI for persistent storage (optional in development — if `MONGODB_URI` is left blank in non-production environments, the server starts an in-memory replica set via `mongodb-memory-server-core`).

## Setup & Development

1. Install dependencies:

   ```bash
   npm install
   ```

2. Configure environment files (optional for local dev):

   Copy `server/.env.example` to `server/.env` and `client/.env.example` to `client/.env` if customizing origins, database URI, Cloudinary media uploads, or transactional email.

3. Start the API and Vite dev server concurrently:

   ```bash
   npm run dev
   ```

   - Web client: `http://localhost:5173`
   - API server: `http://localhost:4000` (proxied from Vite under `/api`, `/uploads`, `/socket.io`)

## Scripts

| Command                                  | Description                                                                           |
| ---------------------------------------- | ------------------------------------------------------------------------------------- |
| `npm run dev`                            | Run `server` and `client` concurrently in watch mode                                  |
| `npm run build`                          | Build production client bundle into `client/dist/`                                    |
| `npm start`                              | Start Express production server (`node src/index.js`)                                 |
| `npm test`                               | Run Vitest suite (`server/test/` + `shared/`)                                         |
| `npm run lint`                           | Run ESLint across all workspaces                                                      |
| `npm run format`                         | Format codebase with Prettier                                                         |
| `npm run format:check`                   | Verify formatting with Prettier                                                       |
| `npm run seed`                           | Seed sample local dev data (refuses production unless `ALLOW_SEED=true`)              |
| `npm run backfill`                       | Backfill `MatchPlayerStats` metadata and `PlayerStats` career totals from ball events |
| `npm run makeAdmin -- <email-or-userId>` | Grant admin privileges to an existing user                                            |

## Environment Variables (`server/.env`)

- `PORT`: HTTP server port (default `4000`)
- `CLIENT_ORIGIN` / `PUBLIC_ORIGIN`: Allowed web origins and verification/reset link base (default `http://localhost:5173`)
- `MONGODB_URI`: MongoDB replica set connection string (required in production)
- `JWT_SECRET`: 32+ character signing secret (required in production)
- `TRUST_PROXY`: Set `1` behind reverse proxies (Render, Railway, Heroku, Nginx) so IP rate limits are accurate
- `COOKIE_CROSS_SITE`: Set `true` only when frontend and API run across different sites over HTTPS
- `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `CLOUDINARY_UPLOAD_PRESET`: Optional Cloudinary video/image storage in production
- `RESEND_API_KEY`, `MAIL_FROM`, `MAIL_WEBHOOK_URL`: Optional password reset & email verification delivery
- `LEADERBOARD_MIN_OVERS`, `LEADERBOARD_MIN_REGISTERED_PER_SIDE`: Minimum qualification thresholds for global leaderboards (defaults `5` overs, `2` registered players per side)

## Architecture Notes

- **API Envelope**: JSON endpoints respond with `{ success, data, error }`.
- **Auth & Realtime**: Cookie-backed JWT access + rotating refresh tokens tracked by `tokenVersion` (`POST /api/v1/auth/logout-all` revokes all active sessions and disconnects live sockets). Live scoring broadcasts compact diffs over Socket.IO (`match:ball`, `match:update`, `match:end`).
- **Scoring Consistency**: Ball-by-ball scoring uses idempotent `clientEventId` operations queued in IndexedDB (`useScoring.js`) and committed inside MongoDB transactions (`writeScoring`).
