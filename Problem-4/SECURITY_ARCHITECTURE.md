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
- **Live role/suspension enforcement**: `auth.middleware.js` reads `agency_memberships` (`role`, `status`) as the single authoritative role/status source on every request, revokes active sessions upon suspension (`MEMBERSHIP_SUSPENDED`), rejects self-role changes (`403` in `updateMemberRole`), and the frontend refreshes `/auth/me` on route navigation to evict stale role permissions.
- **Database-level membership invariants (Phase 2 — `0007_agency_membership_foundation`)**: `agency_memberships` enforces `fk_memberships_user_agency` (`FOREIGN KEY (user_id, agency_id) REFERENCES users(id, agency_id) ON DELETE CASCADE`), `uq_membership_user` (strict one-agency one-membership-per-user model), and `uq_membership_id_agency` (for future organizational composite FKs). Duplicate `users.role` was backfilled into `agency_memberships` and dropped so only one authoritative role exists.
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
  - `0002`–`0006`: `tasks.priority`, calendar partial indexes, `client_notes`, `activity_logs` + FK cascade/set-null cleanup.
  - `0007_agency_membership_foundation`: Ensures `agency_memberships` backfill from `users`, enforces composite FK `fk_memberships_user_agency`, `uq_membership_user`, and `uq_membership_id_agency`, and removes the duplicate `users.role` column so `agency_memberships.role` is the single authoritative role.
  - `0008_departments_and_teams`: Creates `departments`, `teams`, `team_memberships`, and `team_managers` with composite tenant FKs (`ON DELETE RESTRICT`), case-insensitive unique department/team name indexes, and membership/manager constraints.
  - `0009_reporting_hierarchy`: Adds self-referencing reporting relationship (`reports_to_membership_id`, `fk_memberships_reports_to`, `chk_memberships_no_self_report`), `job_title`, hierarchy indexes, and nullable `activity_logs.client_id` for transactional `'hierarchy'` events.
- **Deployment order**:
  1. For an existing pre-Prisma-Migrate DB: `npx prisma migrate resolve --applied 0000_baseline --config prisma7.config.js`
  2. Apply Phase 1 migration: `npx prisma migrate deploy --config prisma7.config.js`
  3. Generate client: `npx prisma generate --config prisma7.config.js`
- **Rollback**: Take a `pg_dump` backup prior to `migrate deploy`. Phase 1 adds new tables/columns without dropping existing client/task data, so rollback restores the backup or drops the new tables while restoring the prior `chk_users_role` constraint.

---

## 9. Phase 5 — Client Ownership & Access Management

- **Client Ownership**: Nullable `clients.owner_user_id` referencing `(id, agency_id)` on `users` via `fk_clients_owner_user` (`ON DELETE RESTRICT`). Only `ADMIN` and `MANAGER` (`CLIENT_OWNERSHIP_MANAGE`) can assign, change, or remove primary owners; suspended users and read-only `VIEWER` users are rejected.
- **Direct Client Memberships (`client_memberships`)**: Scoped per `(agency_id, client_id, user_id)` with `access_level IN ('VIEW', 'EDIT', 'MANAGE')` and non-destructive revocation (`status IN ('ACTIVE', 'REVOKED')`, `revoked_at`). Read-only `VIEWER` users are permanently blocked from receiving `EDIT` or `MANAGE` client access.
- **Team-Based Client Access (`client_team_memberships`)**: Scoped per `(agency_id, client_id, team_id)` with composite FKs to both `clients(id, agency_id)` and `teams(id, agency_id)`. Active members of an active assigned team receive `VIEW` access automatically without auto-creating individual `client_memberships` rows; removing team assignment, leaving a team, or deactivating a team revokes team-derived access immediately while preserving business records.
- **Centralized Resolution (`clientPolicy.service.js`)**: Every client read, edit, overview, note, activity, Kanban, and calendar client-filter check passes through `resolveClientAccess` and `buildAccessibleClientsWhere`, guaranteeing agency isolation and role boundaries at the PostgreSQL query layer.

---

## 10. Phase 6 — Advanced Task Assignment & Team Workflows

- **Task Team Assignment (`task_team_assignments`)**: Additive table storing zero, one, or multiple active team assignments per task with composite foreign keys `(task_id, agency_id) -> tasks(id, agency_id)` (`ON DELETE CASCADE`) and `(team_id, agency_id) -> teams(id, agency_id)` (`ON DELETE RESTRICT`), while preserving `tasks.assigned_to` for the responsible individual and `tasks.created_by` for attribution.
- **Role & Team Manager Scoping (`taskAssignment.service.js`)**: Agency `ADMIN` may assign active agency members and active teams across their agency; `MANAGER` / Team Managers can assign/remove teams only when listed in `team_managers` for those active teams and holding non-`VIEW` client access (`resolveClientAccess` with `EDIT` required). Reporting managers (`reports_to_membership_id`), plain `EMPLOYEE` users, and `VIEW`-only client members are rejected (`403`) on task creation, editing, and assignment mutations.
- **Workload & Search**: `GET /api/v1/workload/teams` and `GET /api/v1/workload/individuals` aggregate active team and employee task counts scoped by client and team visibility rules.
- **Phase 7 Analytics Scope & Deduplication**:
  - **Admin Overview (`GET /api/v1/analytics/agency`)**: Requires `ANALYTICS_AGENCY_READ` (`ADMIN` only); non-admin roles receive `403`.
  - **Scoped Reporting (`/analytics/performance`, `/departments`, `/teams`, `/employees`, `/clients`)**: `MANAGER` access is scoped by `team_managers`, active `team_memberships`, and `agency_memberships` reporting subtrees while strictly intersecting accessible clients; `EMPLOYEE` access is restricted to self-only employee analytics and permitted team/client views; `VIEWER` cannot query individual employee analytics (`403`) or admin overview (`403`).
  - **Data Accuracy**: Archived clients (`archived_at IS NOT NULL`), suspended memberships, and inactive teams are excluded from active counts; PostgreSQL queries deduplicate by `COUNT(DISTINCT tasks.id)` and compute `avgCompletionHours` solely from verified `TASK_COMPLETED` `activity_logs` timestamps (`null` when unavailable).

---

## 11. Graph Phases 1 & 2 — Agency Relationship Explorer & Organization Graph

- **Authentication & Route Protection**: All `/api/v1/graph/*` endpoints enforce `authenticate`, `requireVerifiedEmail`, and `authorizePermissions(PERMISSION_KEYS.GRAPH_READ)` (`ADMIN`, `MANAGER`, `EMPLOYEE`, `VIEWER`), rejecting unauthenticated (`401`), unverified, or unauthorized callers (`403`) while strictly scoping every Prisma query by `req.user.agencyId`.
- **Distinct Organization Relationships**: Organization graph edges keep distinct semantics (`contains_department`, `contains_team`, `belongs_to_team`, `manages_team`, `reports_to`) and preserve the separation between application security roles (`ADMIN`/`MANAGER`/`EMPLOYEE`/`VIEWER`) and organizational `job_title`.
- **Role-Based Visibility & Privacy**:
  - `ADMIN`, `MANAGER`, and `VIEWER` can inspect agency departments, teams, active memberships, managers, and reporting lines; inactive/suspended memberships (`status=INACTIVE` or `ALL`) are restricted to `ADMIN`, `MANAGER`, and `VIEWER` (forced to active-only and restricted fields for `EMPLOYEE`).
  - `EMPLOYEE` visibility is scoped strictly to their own record, direct reporting manager, reporting chain peers/subordinates inside their authorized scope, teammates and managers of teams they actively belong to, and active agency departments/teams. Privileged query filters (`role`, non-`ACTIVE` `status`) and sensitive fields such as email addresses are stripped/blocked for `EMPLOYEE` callers (`403` when targeting unauthorized employees).
- **Graph Safety & Bounded Queries**: Typed ID parsing (`parseGraphNodeId`) prevents cross-entity ID collisions; `orgGraphOverviewQuerySchema` and `orgExpandQuerySchema` enforce bounded caps (`max_nodes <= 100`, `max_edges <= 200`, `limit <= 50`) and explicit field selection without creating any secondary graph database or bypassing PostgreSQL tenant constraints.
