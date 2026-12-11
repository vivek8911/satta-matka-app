# Matka Points

A **play-money** number game with an admin panel, agent dashboard and player app.
Players bet points on Open, Close and Jodi numbers. **Points cannot be bought, sold
or exchanged for cash**, and there are no deposits, payment gateways or cash withdrawals.

## Features

### Admin panel (`/admin`)
- **Dashboard and analytics** for 7, 30 or 90 days: players and agents, active players, bets,
  points staked and paid out, net result, points issued and removed, points in circulation,
  daily charts (each with a table view), bet-type breakdown, wallet activity by type,
  top players and games, and games by status.
- **Users**: search and filter players and agents, see each user's detail (wallet, bet stats,
  recent ledger and bets), block or unblock (takes effect immediately, including
  already-open sessions), and add or remove points with a required reason.
- **Games**: create and edit (while upcoming), activate, close betting, declare the result
  (once only), cancel (refunds every pending bet), and re-check settlement.
- **Bets**: every bet, filterable by game, status and type.
- **Wallet ledger**: every change to every balance, filterable, with totals.
- **Wallet requests**: review player requests to add or withdraw points, with optional admin replies.
- **Wallet Banners**: upload a JPG/JPEG or PNG from the admin page and publish it directly
  to the player and agent Wallet pages.
- **Audit log**: every admin action, with who did it, when and from which IP.
- **App download** (Settings → App download): turn on a "Download APK" button shown at the
  top of the login, register and player home pages. The link must be `https://…` or a file
  on this site; put the APK at `frontend/public/downloads/app.apk` and use `/downloads/app.apk`.

### Agent dashboard (`/agent`)
- Players registered under the agent, their bets and totals, and a sign-up link.
  Agents never see their players' email, phone or KYC data.

### Player app (`/play`)
- Register and log in, then play the games that are open, see results and bet history.
- **Wallet**: balance, a daily bonus, point-addition requests, withdrawal requests with a
  message to the admin, and request and transaction history. Admin approval is required;
  all points are virtual and no money is paid out.

## Project layout

```
backend/    Express + MongoDB API (see docs/API.md)
  app.js        builds the Express app (used by server.js and the tests)
  server.js     loads .env, checks config, connects to MongoDB, starts listening
  config.js     every environment variable in one place
  middleware/   auth (re-checks the account on every request), roles, validation, errors, rate limits
  models/       User, Game, Bet, WalletTransaction (ledger), WalletRequest, AuditLog, Payment (legacy, unused)
  services/     walletService (the only way balances change), gameService, analyticsService, audit, db
  routes/       auth, users, wallet, games, bets, results, agent, admin
  tests/        Jest + Supertest against an in-memory MongoDB
frontend/   React (Vite) player app plus a separately deployable admin app
docs/API.md   endpoint reference
```

## Running locally

Requirements: Node.js 20+ and MongoDB (local `mongod` or Atlas).

```bash
# 1. Backend
cd backend
npm install
cp ../.env.example .env        # then set JWT_SECRET (see the comment in the file)
npm run dev                    # http://localhost:5001

# 2. Create the first admin (interactive)
node models/create-admin.js

# 3. Player frontend (in another terminal)
cd frontend
npm install
npm run dev                    # http://localhost:5173 (proxies /api to :5001)

# 4. Separate admin frontend (another terminal)
npm run dev:admin              # http://127.0.0.1:5174 (proxies /api to :5001)
```

Admins sign in at `http://127.0.0.1:5174/login` with their username. Players and agents
use the player site at `http://localhost:5173` and sign in with their email. The player
login has no admin option, and admin screens are not included in the player app. The admin
frontend has a separate entry point, build output, login screen and browser origin; the
backend still checks the account role and status for every protected admin request.

### Render deployment

`render.yaml` defines three separate Render services: the API, player site and admin site.
Create a Render Blueprint from this repository and provide a MongoDB Atlas connection string
for `MONGO_URI` when prompted. The Blueprint uses database-backed image storage so uploaded
wallet banners survive API restarts. It also sets the player/admin URLs and API origins for
the default Render service names; if Render assigns different URLs, update `VITE_API_BASE`,
`VITE_ADMIN_URL`, `VITE_SITE_URL` and `CORS_ORIGINS` to match, then redeploy the affected
services. Admin routes remain protected by backend authentication and role checks; a separate
frontend origin is not a substitute for those checks.

## Android app (APK)

The `frontend/android` folder is a [Capacitor](https://capacitorjs.com) wrapper around the same
React app. Requirements: JDK 21 and the Android SDK (Android Studio installs both).

1. Deploy the player website and backend first. In Render, add `https://localhost` to
   `CORS_ORIGINS` (the origin the app runs on).
2. Put your player site's address in `frontend/.env.android` as `VITE_API_BASE`.
3. Build:
   ```bash
   cd frontend
   npm run apk            # signed release APK  (npm run apk -- --debug for a debug build)
   ```
   The APK is copied to `frontend/public/downloads/app.apk`. Redeploy the site, then in
   **Admin → Settings → App download** set the link to `/downloads/app.apk` and switch it on.
4. Before each new release, raise `versionCode` (and `versionName`) in `frontend/android/app/build.gradle`.

**Signing key:** `frontend/android/release.jks` and `keystore.properties` sign the app. They are
git-ignored; back them up privately. Without them you cannot ship updates that install over
the existing app.

## Tests

```bash
cd backend
npm test             # 83 tests, uses an in-memory MongoDB (no real database touched)
npm run test:coverage
```

The suite runs on a replica set (transactions on) and on a standalone server
(transactions off), and includes regression tests for every issue found in the audit:
fake deposits, double credits, simultaneous requests overspending a balance, blocked
users keeping access, reading other players' bets, agent routes open to players,
jodi bets never winning, results declared twice, and error messages leaking internals.

## Environment variables

All are listed with defaults in [`.env.example`](.env.example) and read in
[`backend/config.js`](backend/config.js). `JWT_SECRET` is required: the server refuses to
start without it, with the placeholder value, or with fewer than 32 characters.
Set `IMAGE_STORAGE=database` on hosts with ephemeral disks so admin-uploaded images survive
restarts and redeploys. The Render blueprint uses this setting automatically.

## Security notes
- Never commit `backend/.env`. It is excluded by `.gitignore` and `.dockerignore`.
- Serve the API over HTTPS in production and set `CORS_ORIGINS` and `TRUST_PROXY`.
- Passwords are hashed with bcrypt. Password hashes, KYC fields and admin-only data are
  never returned by the API.
- Consider adding 2FA for admin accounts.
