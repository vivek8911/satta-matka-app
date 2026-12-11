# API reference

Base path `/api`. JSON in and out. Responses have `success: true|false`; errors have a
`message` and, for validation failures, `errors: [{ field, message }]`.

**Auth:** send `Authorization: Bearer <token>`. On every request the server re-loads the
account, so a blocked, banned, deactivated or deleted account is refused immediately (403/401),
and the role always comes from the database.

**Status codes:** 400 invalid input · 401 not signed in · 403 not allowed / blocked ·
404 not found · 409 conflicts with current state (e.g. result already declared) ·
429 rate limited or daily bonus already claimed · 500 internal error (no details exposed).

**Rate limits:** all `/api` routes share `RATE_LIMIT_MAX` requests per window per IP;
`/auth/login`, `/auth/register` and `/admin/login` have the stricter `RATE_LIMIT_AUTH_MAX`.

Points are whole numbers. They have no cash value.

---

## Health
| Method | Path | Notes |
|---|---|---|
| GET | `/health` | 200 when the database is connected, 503 otherwise. Not rate limited. |

## Auth
| Method | Path | Body | Notes |
|---|---|---|---|
| POST | `/auth/register` | `name, email, phone (10–15 digits), password (8+), role: player\|agent, agentId?` | Returns `token`, `user`. Credits the signup bonus. `agentId` must be an active agent. 409 if the email exists. |
| POST | `/auth/login` | `email, password` | Email match is case-insensitive. 403 if blocked. |
| POST | `/admin/login` | `username, password` | Admins only. |
| GET | `/admin/session` | – | Current admin identity. |

## Profile
| Method | Path | Notes |
|---|---|---|
| GET | `/users/profile` | Own profile (no password/KYC). |
| PUT | `/users/profile` | `name?`, `phone?` only. |
| GET | `/users/wallet` | Own wallet (kept for older clients; prefer `/wallet`). |

## Wallet (players and agents)
| Method | Path | Body / query | Notes |
|---|---|---|---|
| GET | `/wallet` | – | `wallet`, `dailyBonus { amount, available, nextAvailableAt }`, last 10 `recentTransactions`. |
| GET | `/wallet/transactions` | `page, limit (≤100), type?` | Own ledger, newest first. `gameId` is populated with `{ _id, gameName }`. |
| GET | `/wallet/requests` | – | Up to 50 of the caller's own point and withdrawal requests, newest first. |
| POST | `/wallet/requests` | `type: add_points\|withdrawal, amount, message?, requestId?` | Whole point amount, subject to the configured maximum. Add-point requests wait for admin review. Withdrawal requests require a 3–500 character message and hold the requested points until review; rejection returns them. `requestId` makes retries idempotent. |
| POST | `/wallet/daily-bonus` | – | Once per `DAILY_BONUS_INTERVAL_HOURS`. 429 with `nextAvailableAt` otherwise. Simultaneous claims pay once. |

Ledger entry (`WalletTransaction`): `type, direction (credit|debit), amount, balanceBefore,
balanceAfter, betId?, gameId?, actorId?, reason?, createdAt`.
Types: `signup_bonus, daily_bonus, admin_credit, bet_win, bet_refund, withdrawal_refund`
(credits) and `admin_debit, bet_stake, player_withdrawal, withdrawal_hold` (debits).

## Games
| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `/games?status=` | any user | Newest first, max 200. |
| GET | `/games/active` | any user | Active and closed games. |
| GET | `/games/:gameId` | any user | |
| POST | `/games` | admin | `gameName, startTime, closingTime, description?, minBet?, maxBet?, payouts? { single, jodi }`. Starts `upcoming`. |
| PATCH | `/games/:gameId` | admin | Same fields; only while `upcoming`. |
| POST | `/games/:gameId/activate` | admin | upcoming → active. 409 if closing time has passed. |
| POST | `/games/:gameId/close` | admin | active → closed (betting stops). |
| POST | `/games/:gameId/result` | admin | `openNumber, closeNumber` (single digits). active/closed → result_declared, then settles every bet. **Only once**: 409 afterwards. |
| POST | `/results/declare/:gameId` | admin | Same as above (older path). |
| POST | `/games/:gameId/cancel` | admin | upcoming/active/closed → cancelled; refunds all pending bets. |
| POST | `/games/:gameId/settle` | admin | Re-runs settlement for a declared/cancelled game. Never pays twice; pays any missing credit. |
| GET | `/results` | any user | Last 100 declared games. |

Lifecycle and settlement responses include `settlement: { won, lost, refunded, skipped }`.

### Bet rules
| Type | Number | Wins when | Pays (gross, stake included) |
|---|---|---|---|
| open | one digit `0`–`9` | equals the open digit | stake × `payouts.single` (default 9) |
| close | one digit `0`–`9` | equals the close digit | stake × `payouts.single` |
| jodi | two digits `00`–`99` | equals open digit followed by close digit | stake × `payouts.jodi` (default 90) |
| haruf | – | not accepted (rules not defined); legacy pending haruf bets are refunded | – |

Winnings are rounded down to whole points. Betting is accepted only while the game is
`active` and between `startTime` and `closingTime`.

## Bets
| Method | Path | Who | Notes |
|---|---|---|---|
| POST | `/bets` (or `/bets/place`) | player | `gameId, betType, number (string), amount`. Takes the stake atomically; simultaneous bets can never overspend. Records the player's agent. |
| GET | `/bets/me` | any user | Own bets; `status?, gameId?, page, limit`. |
| GET | `/bets/me/stats` | any user | Own totals: `total, pending, won, lost, cancelled, staked` (refunds excluded), `winnings, winRate`. |
| GET | `/bets/player/:playerId` | the player, their agent, or an admin | 403 for anyone else. |

## Leaderboard
| Method | Path | Notes |
|---|---|---|
| GET | `/leaderboard` | Any user. `period: week\|month\|all` (default week), `limit ≤100`. Players ranked by points won on settled bets (ties: more wins, then fewer bets). Blocked/banned/inactive players are left out. Each entry: `rank, name` ("First L."), `isYou, bets, wins, winRate, pointsWon, net`. Also `you` (the caller's entry or null) and `totalPlayers`. No email, username, phone or IDs. |

## Agent
| Method | Path | Notes |
|---|---|---|
| GET | `/agent/dashboard` | Agent only. Own players (name, username, balance, status, joined), bet totals, 10 recent bets. |
| GET | `/agent/players` | Agent only. |

## Admin (all require an active admin)
| Method | Path | Query / body | Notes |
|---|---|---|---|
| GET | `/admin/overview` | – | Counts and 8 newest users. |
| GET | `/admin/dashboard` | – | All-time totals: users, points issued/removed/staked/paid out/in circulation. |
| GET | `/admin/analytics` | `days (1–366, default 30)` or `from, to` (ISO dates, ≤366 days) | `summary`, `daily[]`, `betTypes[]`, `ledger[]`, `topGames[]`, `topPlayers[]`. Days are grouped in `ANALYTICS_TIMEZONE`. |
| GET | `/admin/users` | `page, limit (≤50), search, role, status` | Search covers name, username, email and phone; phone is never returned. |
| GET | `/admin/users/:userId` | – | Profile, wallet, bet stats, agent, 10 recent bets, 20 recent ledger entries. No password, phone or KYC. |
| PUT | `/admin/users/:userId/block` | `reason?` | Players/agents only; not yourself. Audited. |
| PUT | `/admin/users/:userId/unblock` | – | Audited. |
| POST | `/admin/users/:userId/wallet/adjustments` | `direction: credit\|debit, amount, reason (3–200)` | Players/agents only. Debit cannot exceed the balance. Ledger + audit written together. |
| GET | `/admin/wallet-requests` | `status?, type?, page, limit` | Review wallet requests; defaults to pending requests and returns a pending count. |
| POST | `/admin/wallet-requests/:requestId/approve` | `adminMessage?` | Approves an add-points request or finalizes a held withdrawal. |
| POST | `/admin/wallet-requests/:requestId/reject` | `adminMessage?` | Rejects an add-points request or returns held withdrawal points to the player. |
| GET | `/admin/transactions` | `page, limit, userId?, type?, direction?, from?, to?` | Ledger with user/actor/game names and `totals { credit, debit }`. |
| GET | `/admin/bets` | `page, limit, gameId?, userId?, status?, betType?, from?, to?` | |
| GET | `/admin/audit-logs` | `page, limit, action?, targetId?, from?, to?` | Actions: `user.block`, `user.unblock`, `wallet.credit`, `wallet.debit`, `game.create`, `game.update`, `game.activate`, `game.close`, `game.cancel`, `game.declare_result`, `game.settle`, `banner.upload`, `banner.update`, `banner.delete`. |

## Banner
An announcement image that admins manage and players see on the Wallet, Daily Bonus, or
Request points section. Choose the `request_points` placement to show it inside the point
request form; that placement accepts JPG/JPEG images. It is for announcements only; it must
not carry payment details (points are free and can't be sold).

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `/banners?placement=wallet\|bonus\|request_points` | signed-in user | Live banners for the user's role and selected placement. The wallet image is refreshed while the page remains open. |
| GET | `/banners/:id/image/:variant` | public | Image bytes for a live banner; variant is `desktop` or `mobile`. |
| GET | `/admin/banners` | admin | Banner list, upload limits and image dimensions. |
| POST | `/admin/banners` | admin | Creates a draft banner. Set placement, audience, and optional display text before uploading and publishing. |
| PUT | `/admin/banners/wallet-image` | admin | Uploads raw JPG/JPEG or PNG bytes, up to 2 MB. Publishes the image to all player and agent Wallet pages immediately. |
| GET | `/admin/banners/wallet-image` | admin | Current quick-upload wallet image metadata and versioned preview path. |
| DELETE | `/admin/banners/wallet-image` | admin | Removes the quick-upload wallet image. |
| PUT | `/admin/banners/:id/image/:variant` | admin | Uploads an image to a draft banner; detects file type from bytes (PNG, JPEG, WebP or GIF). Request points placements require JPG/JPEG. |
| PATCH | `/admin/banners/:id` | admin | Saves banner text, placements, audience, schedule or active state. |
| DELETE | `/admin/banners/:id` | admin | Deletes a banner and its images. |

## Removed endpoints
`/api/payments/deposit`, `/api/payments/confirm` and `/api/payments/withdrawal` were removed:
the confirm endpoint credited wallets without any payment check, and the app no longer
handles money. The `Payment` model is kept only so old records can still be read.

## Open questions
- **Haruf rules**: how a haruf bet wins and what it pays. Until then, haruf bets are refused.
- **Panna/Patti**: results are currently single open and close digits; three-digit panna
  results and bets are not supported.
- **Agent sign-up**: anyone can currently register as an agent. Should agents be created
  only by admins?
