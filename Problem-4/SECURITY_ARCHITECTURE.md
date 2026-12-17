# Phase 1 Security Architecture & Operations Guide

## 1. Authentication & Refresh Token Rotation Lifecycle
- **Access Tokens (`JWT_ACCESS_SECRET`, default `15m`)**: Signed JWTs containing `{ userId, agencyId, role, sid, type: 'access' }`. Kept **in JavaScript memory only** on the React frontend (`src/api/apiClient.js`), never persisted in `localStorage` or `sessionStorage`.
- **Refresh Tokens (`JWT_REFRESH_SECRET`, default `7d`)**: High-entropy 48-byte random opaque tokens (`crypto.randomBytes(48).toString('base64url')`).
  - Only the **HMAC-SHA256** digest keyed by `JWT_REFRESH_SECRET` (`token_hash`) is persisted in PostgreSQL `sessions`.
  - Delivered exclusively via `HttpOnly` cookie `ctt_refresh_token` (`Path=/api`, `SameSite=Lax` configurable via `COOKIE_SAME_SITE`, `Secure` in production or `COOKIE_SECURE=true`).
- **Atomic Rotation & Reuse Detection (`auth.service.js#refreshSession`)**:
  - Executes inside `prisma.$transaction`.
  - Atomically claims the session row using `updateMany` with `where: { id, used_at: null, revoked_at: null, expires_at: { gt: now } }`.
  - Concurrent refresh requests serialize on PostgreSQL's row lock; only **one** request can ever succeed (`count === 1`).
  - Presenting an already-used or revoked token triggers **family revocation** (`revoked_at = now`, `revoke_reason = 'TOKEN_REUSE_DETECTED'`) across all sessions sharing `family_id`, immediately invalidating both stolen and successor sessions.
- **Session Verification (`auth.middleware.js`)**:
  - Validates the JWT signature and `type === 'access'`, then verifies the referenced `sessions.id` row is unrevoked and unexpired, and reads the authoritative `agency_memberships.role` and `status`.
  - Result: `logout`, `logout-all`, `reset-password`, and membership suspension invalidate existing access tokens **immediately**.

## 2. CSRF Protection
- Cookie-authenticated endpoints (`POST /api/v1/auth/refresh`, `POST /api/v1/auth/logout`) enforce:
  1. `Origin` header validation against the `CORS_ORIGIN` allowlist when present.
  2. Double-submit CSRF cookie check (`ctt_csrf_token` cookie matched against `X-CSRF-Token` request header via `crypto.timingSafeEqual`).

## 3. Agency-Scoped RBAC Permission Matrix

| Capability | ADMIN | MANAGER | EMPLOYEE | VIEWER |
| :--- | :---: | :---: | :---: | :---: |
| View `/auth/me`, refresh, logout, recovery | Yes | Yes | Yes | Yes |
| View agency team (`GET /auth/users`) | Yes | Yes (Read-only) | No (`403`) | No (`403`) |
| Create users / change roles / suspend (`POST/PATCH /auth/users*`) | Yes | No (`403`) | No (`403`) | No (`403`) |
| View active clients (`GET /clients`, `GET /clients/:id`) | Yes | Yes | Assigned only | Yes |
| Create / edit active clients (`POST/PATCH /clients`) | Yes | Yes | No (`403`) | No (`403`) |
| Archive / view archived / restore clients | Yes | No (`403`) | No (`403`) | No (`403`) |
| View client tasks & overdue dashboard | Yes | Yes | Assigned only | Yes |
| View task dependencies (`GET /tasks/:id/dependencies`) | Yes | Yes | Assigned only | Yes |
| Create tasks & manage same-client dependencies | Yes | Yes | No (`403`) | No (`403`) |
| Assign/reassign tasks to active agency members (`assigned_to`) | Yes | Yes | No (`403`) | No (`403`) |
| Update task fields (`title`, `description`, `due_date`, `assigned_to`) | Yes | Yes | No (`403`) | No (`403`) |
| Update task `status` (`todo`, `in_progress`, `done`) | Yes | Yes | Assigned only | No (`403`) |

- Centralized permissions (`backend/src/config/permissions.js` + `frontend/src/utils/permissions.js`) drive backend middleware (`authorizePermissions`, `enforceAllowedBodyFields`) and frontend route/UI controls (`App.jsx`, `ClientsPage.jsx`, `ClientTasksView.jsx`, `TeamPage.jsx`).
- **Employee strict field whitelisting**: `enforceAllowedBodyFields` rejects any request field other than `status` with `403` before validation strips unknown fields.
- **Last-active-Admin concurrency lock**: `auth.service.js` (`updateMemberRole`, `updateMemberStatus`) locks the parent `agencies` row (`SELECT ... FOR UPDATE`) inside `prisma.$transaction`, preventing concurrent demotions or suspensions from leaving zero active `ADMIN`s.
- **Task & Dependency concurrency/archival rules**: `addTaskDependency` locks the `agencies` row inside `prisma.$transaction` before BFS cycle detection and enforces same-client prerequisites; tasks under archived clients remain preserved in PostgreSQL as read-only (`400`) until restored by an `ADMIN`.
- **Live role/suspension enforcement**: `auth.middleware.js` reads `agency_memberships` (`role`, `status`) on every request, revokes active sessions upon suspension (`MEMBERSHIP_SUSPENDED`), and the frontend refreshes `/auth/me` on route navigation to evict stale role permissions.
- Cross-agency user IDs or task assignments return `404` and are blocked by PostgreSQL composite foreign keys `(id, agency_id)`.

## 4. Email Service (Brevo) & Templates
- Provider abstraction in `backend/src/services/email/`:
  - `email.service.js`: Provider-independent dispatcher (`brevo` via `POST https://api.brevo.com/v3/smtp/email`, or `console`/`dev` capture provider in dev/test).
  - `templates.js`: Escaped HTML + plain-text templates for email verification, password reset, password changed notification, and new login notification.
  - Failed deliveries log failure metadata (never raw tokens or links) and invalidate unsent tokens so accounts are never falsely marked sent or verified.

## 5. Password Reset & Email Verification
- **Password Reset**: `POST /api/v1/auth/forgot-password` and `POST /api/v1/auth/reset-password`.
  - Uses 32-byte random tokens stored as SHA-256 hashes in `password_reset_tokens` (30m default expiry).
  - Returns generic `200` responses for unknown emails (anti-enumeration).
  - Atomic single-use claim prevents concurrent reuse; revokes all active `sessions` on reset and sends password-changed notification.
- **Email Verification**: `POST /api/v1/auth/verify-email` and `POST /api/v1/auth/resend-verification`.
  - New accounts start with `email_verified = false`; existing pre-migration accounts also remain `email_verified = false` until verified.
  - **Unverified User Policy**: Unverified accounts can `login`, `refresh`, `logout`, `logout-all`, read `GET /auth/me`, `verify-email`, `resend-verification`, `forgot-password`, and `reset-password`, while workspace endpoints (`/clients*`, `/tasks*`, `/auth/users*`) return `403` (`EMAIL_NOT_VERIFIED`).

## 6. Brute-Force Protection, Rate Limiting & Hardening
- `rateLimit.middleware.js`: Configurable `express-rate-limit` instances for global traffic (`300/15m`), login (`15/15m`, `skipSuccessfulRequests: true`), password reset (`5/15m`), and verification resend (`5/15m`). Uses `MemoryStore` for single-instance/dev and documents `REDIS_URL` requirement for multi-instance production.
- `loginProtection.service.js`: Progressive exponential delay after `LOGIN_DELAY_THRESHOLD` (default `3`) failed logins and temporary cooldown (`429` with `Retry-After`) after `LOGIN_COOLDOWN_THRESHOLD` (default `8`) failures—preventing permanent account lockout DoS while leaving password reset accessible.
- Hardening in `app.js`, `server.js`, and `error.middleware.js`: `helmet`, strict `cors` allowlist, `100kb` payload limit (`413`), optional `ENFORCE_HTTPS=true`, `trust proxy`, startup `validateEnv()`, safe production `errorHandler`, and structured `security_events` auditing without sensitive secrets.

## 7. Database Migration & Rollback Strategy
- Migrations live in `backend/prisma/migrations/`:
  - `0000_baseline`: Existing 5-table schema + `002_level2_indexes.sql`.
  - `0001_phase1_auth_security`: Non-destructive role normalization (`'admin' -> 'ADMIN'`, `'member' -> 'EMPLOYEE'`), `email_verified` columns, `agency_memberships` backfill, `sessions`, `password_reset_tokens`, `email_verification_tokens`, and `security_events`.
- **Deployment order**:
  1. For an existing pre-Prisma-Migrate DB: `npx prisma migrate resolve --applied 0000_baseline --config prisma7.config.js`
  2. Apply Phase 1 migration: `npx prisma migrate deploy --config prisma7.config.js`
  3. Generate client: `npx prisma generate --config prisma7.config.js`
- **Rollback**: Take a `pg_dump` backup prior to `migrate deploy`. Phase 1 adds new tables/columns without dropping existing client/task data, so rollback restores the backup or drops the new tables while restoring the prior `chk_users_role` constraint.
