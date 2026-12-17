# Phase 1: Production-Ready Authentication & Security — Implementation Plan

## 1. Existing Architecture Summary
- **Backend (`Problem-4/backend`)**: Node.js (ESM, `"type": "module"`), Express `^5.3.0`, Prisma `^7.10.1` (`@prisma/adapter-pg` + `pg`), Zod `^4.6.7`, Jest `^30.5.2` + Supertest `^7.3.2`. Modular layers: `routes -> middleware -> controllers -> services -> lib/prisma`.
- **Frontend (`Problem-4/frontend`)**: React `^19.3.1`, Vite `^8.4.0`, plain CSS, Nginx `1.27-alpine` reverse proxy (`/api/*` -> `http://backend:5000/api/*`).
- **Database (`PostgreSQL 17`)**: Initialized via `prisma/sql/001_init_schema.sql` and `002_level2_indexes.sql`. Currently 2 agencies, 2 users (`role = 'admin'`), 5 clients, and 4 tasks exist in local PostgreSQL. No `prisma/migrations` directory exists yet (`not managed by Prisma Migrate`).

## 2. Existing Authentication Flow
- `POST /api/auth/register` creates an agency + user (`role: 'admin'`) inside `prisma.$transaction`, hashes password with `bcryptjs` (cost 10), signs a single long-lived JWT (`7d`) using `JWT_SECRET`, and returns `{ token, user }`.
- `POST /api/auth/login` validates credentials via `bcryptjs.compare`, checks for multi-agency email ambiguity (`409` if multiple agencies match without `agencyId`), and returns `{ token, user }`.
- `middleware/auth.middleware.js` verifies `Authorization: Bearer <token>` and attaches `req.user = { userId, agencyId, role }`.
- Frontend `src/api/apiClient.js` stores the token in `localStorage` (`ctt_auth_token`), attaches it as a Bearer header, and logs out on `401`.

## 3. Existing Database Schema Summary
- `agencies (id, name, created_at)`
- `users (id, agency_id, name, email, password_hash, role, created_at)` with `chk_users_role CHECK (role IN ('admin', 'member'))`, `UNIQUE (agency_id, email)`, `UNIQUE (id, agency_id)`.
- `clients (id, agency_id, name, email, phone, status, archived_at, created_at, updated_at)` with `UNIQUE (id, agency_id)`.
- `tasks (id, agency_id, client_id, assigned_to, created_by, title, description, due_date, status, created_at, updated_at)` with composite tenant-safe FKs to `clients(id, agency_id)` and `users(id, agency_id)`.
- `task_dependencies (task_id, depends_on_task_id, agency_id, created_at)` with composite FKs to `tasks(id, agency_id)`.

## 4. Existing Security Controls
- `bcryptjs` password hashing.
- Tenant-isolated composite foreign keys `(id, agency_id)` in PostgreSQL and `agency_id` scoping in services.
- Zod schema validation (`validate.middleware.js`) and strict `BigInt` parameter parsing (`parseId.js`).
- Centralized `errorHandler` hiding stack traces outside `NODE_ENV=development`.

## 5. Missing Functionality (Phase 1 Scope)
1. **Refresh Token Rotation & Sessions**: Short-lived access tokens (`15m`), separate secrets (`JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET`), opaque high-entropy refresh tokens stored hashed (SHA-256) in `sessions`, HttpOnly cookie transport, concurrent-safe DB transaction rotation, family reuse detection, `/logout` & `/logout-all`.
2. **Agency-Scoped RBAC**: `agency_memberships` table with roles `ADMIN`, `MANAGER`, `EMPLOYEE`, `VIEWER` and membership status `ACTIVE | SUSPENDED`; reusable `authorizeRoles(...)` middleware; resource-level checks (`assigned_to` / ownership); admin user & membership management endpoints.
3. **Secure Password Reset & Brevo Email Service**: Provider-independent email service (`brevo` REST API + `console`/`memory` dev/test provider), HTML/text templates, `password_reset_tokens` table (hashed tokens, 30m default expiry, single-use transactional invalidation, session revocation on reset, generic responses).
4. **Email Verification**: `email_verified` / `email_verified_at` on `users` (no auto-verification of existing rows), `email_verification_tokens` table, `verify-email` & `resend-verification`, verification policy allowing login/recovery/verification while gating domain mutations until verified.
5. **Login Protection & Rate Limiting**: Configurable rate-limit abstraction (Redis-ready store interface + in-memory fallback), brute-force protection on login/reset/resend, progressive delay/backoff for repeated failures, structured security event logging without sensitive data.
6. **Application Security Hardening**: `helmet`, strict CORS (`credentials: true`, origin allowlist), `cookie-parser`, CSRF protection (double-submit/custom header + `SameSite` policy for cookie-authenticated endpoints), body size limits (`100kb`), startup env validation, `npm audit` check.

## 6. Potential Breaking Changes & Compatibility Strategy
- **API Versioning**: Mount auth, clients, tasks, and health routes under both `/api/v1/*` (spec target) and `/api/*` (backward compatibility for existing tests and Nginx config).
- **Access Token Shape**: Return `accessToken` alongside `token` (compatibility alias) in `/auth/login` and `/auth/register`, and send refresh token exclusively via `HttpOnly` cookie (`ctt_refresh_token`).
- **Role Case Change**: Existing DB check constraint `chk_users_role` restricts `users.role` to `'admin' | 'member'`. Migration will map `'admin' -> 'ADMIN'`, `'member' -> 'EMPLOYEE'`, update the constraint, and populate `agency_memberships`.
- **Email Verification Policy**: Unverified users can still `login`, `refresh`, `logout`, `logout-all`, `GET /me`, `verify-email`, `resend-verification`, `forgot-password`, and `reset-password`, while workspace operations (`/clients`, `/tasks`, user management) require a verified email (`403 EMAIL_NOT_VERIFIED`). Existing integration tests will verify their created test accounts in `beforeAll` so all existing assertions stay intact.

## 7. Database Migration Plan
1. Baseline existing PostgreSQL schema (`0000_baseline`) matching `001_init_schema.sql` + `002_level2_indexes.sql` and mark it applied via `prisma migrate resolve --applied` (no data loss, no reset).
2. Create `0001_phase1_auth_security` migration adding:
   - `email_verified` (`BOOLEAN NOT NULL DEFAULT false`) and `email_verified_at` (`TIMESTAMPTZ(6)`) to `users`.
   - Role constraint migration (`'admin' -> 'ADMIN'`, `'member' -> 'EMPLOYEE'`) and new check constraint `('ADMIN', 'MANAGER', 'EMPLOYEE', 'VIEWER')`.
   - `agency_memberships` table backfilled from existing `users` rows (`role` copied, `status = 'ACTIVE'`).
   - `sessions`, `password_reset_tokens`, and `email_verification_tokens` tables with indexes and cascading FKs.
   - `login_attempts` / `security_events` support (or in-DB/store rate-limit & audit tracking as needed).
3. Verify schema integrity and non-destructive row preservation against PostgreSQL.

## 8. Implementation Sequence
- **Milestone 0**: Inspection & `PHASE1_SECURITY_PLAN.md` (this document).
- **Milestone 1**: Prisma schema + baseline & Phase 1 SQL migrations.
- **Milestone 2**: Refresh token rotation, HttpOnly cookies, CSRF guard, `/api/v1/auth/{login,refresh,logout,logout-all,me}` + tests.
- **Milestone 3**: Agency-scoped RBAC (`agency_memberships`, `authorizeRoles`, resource-level checks, user management endpoints) + tests.
- **Milestone 4**: Brevo email service abstraction + forgot-password / reset-password + tests.
- **Milestone 5**: Email verification (`verify-email`, `resend-verification`, verification gate) + tests.
- **Milestone 6**: Rate limiting, brute-force protection, Helmet, strict CORS, env validation, body limits, security logging + tests.
- **Milestone 7**: Frontend integration (in-memory access token or safe refresh bootstrap, single-flight refresh lock, forgot/reset password, email verification, RBAC UI, logout-all) + Vitest frontend tests.
- **Milestone 8**: README & `.env.example` updates, dependency audit, full regression run, and production readiness review.

## 9. Testing Strategy
- **Backend Unit + Integration + Security Tests (Jest + Supertest)**: Dedicated test files for refresh rotation/reuse/concurrency, RBAC & privilege escalation, password reset, email verification, rate limiting, and full regression of all 5 existing suites.
- **Frontend Tests (Vitest + React Testing Library)**: Auth state, single-flight token refresh, expired sessions, protected views, role-based navigation, password reset, and email verification flows.

## 10. Git Milestone Plan
Each verified milestone is committed separately (without touching unrelated `Problem-1/` or `APPROACH.md` changes) and pushed to `origin/main`:
1. `docs: add Phase 1 security implementation plan`
2. `feat(auth): add secure authentication database models`
3. `feat(auth): implement refresh token rotation and session management`
4. `feat(auth): implement agency scoped RBAC`
5. `feat(auth): implement secure password recovery`
6. `feat(auth): add email verification workflow`
7. `security: harden authentication and API protection`
8. `feat(auth): integrate production authentication flows and tests`
9. `docs: document production authentication and security`
