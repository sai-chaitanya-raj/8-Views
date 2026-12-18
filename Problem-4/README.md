# Client Task Tracker (Problem 4)

A full-stack multi-agency Client & Task Tracker web application packaged with Docker Compose so you can start the database, backend API, and frontend UI in minutes with zero manual PostgreSQL or Node.js setup.

---

## 1. Project Overview

Agencies use the Client Task Tracker to manage their clients, track client tasks with due dates and statuses (`todo`, `in_progress`, `done`), enforce task dependency prerequisites (blocking `in_progress` until prerequisites are `done` and rejecting circular loops), and monitor overdue tasks per client—with strict multi-agency data isolation enforced via JWT authentication and PostgreSQL composite foreign keys.

---

## 2. Technology Stack

- **Frontend:** React 19, Vite, CSS (served by Nginx `1.27-alpine`)
- **Backend:** Node.js 22, Express 5, Zod validation, JWT (`jsonwebtoken`), `bcryptjs`
- **Database & ORM:** PostgreSQL 17 (`postgres:17-alpine`), Prisma 7 (`@prisma/client` + `@prisma/adapter-pg`)
- **Testing:** Jest + Supertest
- **Containerization:** Docker + Docker Compose

---

## 3. Prerequisites

- **Git**
- **Docker** (with **Docker Compose v2+**)

*(You do not need to install Node.js, PostgreSQL, or Prisma locally to run the Dockerized application.)*

---

## 4. Docker Installation Requirements

- **Windows / macOS:** Install [Docker Desktop](https://www.docker.com/products/docker-desktop/) (includes Docker Engine and `docker compose`). Ensure Docker Desktop is running before executing commands.
- **Linux:** Install Docker Engine and the `docker-compose-plugin` package, and ensure the Docker daemon is running.

Verify installation:
```bash
docker --version
docker compose version
```

---

## 5. Clone Instructions

```bash
git clone https://github.com/sai-chaitanya-raj/8-Views.git
cd 8-Views/Problem-4
```

---

## 6. Environment Setup

Create your local `.env` file inside `Problem-4/` from `.env.example`:

```bash
cp .env.example .env
```

*(On Windows PowerShell: `Copy-Item .env.example .env`)*

Default variables in `.env.example`:
- `POSTGRES_DB=client_task_tracker`
- `POSTGRES_USER=postgres`
- `POSTGRES_PASSWORD=replace_with_strong_db_password` *(change for production use; avoid URL-reserved characters or URL-encode them)*
- `PORT=5000`
- `JWT_SECRET=replace_with_a_long_random_jwt_secret` *(replace with a strong random string)*
- `JWT_EXPIRES_IN=7d`
- `CORS_ORIGIN=http://localhost:3000`
- `FRONTEND_PORT=3000`
- `BACKEND_PORT=5000`

*(`.env` is gitignored so local secrets are never committed.)*

---

## 7. Quick Start — Start the Application

From inside `Problem-4/`:

```bash
cd Problem-4
cp .env.example .env
docker compose up --build -d
```

### Expected Output
Compose pulls `postgres:17-alpine`, builds `backend` and `frontend`, initializes the database schema and indexes automatically, and waits for health checks in order:
```text
Container problem-4-db-1        Healthy
Container problem-4-backend-1   Healthy
Container problem-4-frontend-1  Started
```

### Quick Verification Procedure
1. Check container health:
   ```bash
   docker compose ps
   ```
   All three services (`db`, `backend`, `frontend`) should show `healthy`.
2. Check the API through Nginx:
   ```bash
   curl http://localhost:3000/api/health
   ```
   Expected response: `{"success":true,"message":"Client Task Tracker API is running",...}`
3. Open **http://localhost:3000** in your browser, click **Register Agency** to create your first agency workspace, and start creating clients, tasks, and dependencies.

---

## 8. Frontend URL

- **http://localhost:3000** (served via Nginx; `/api/*` requests are proxied internally to the backend service)

---

## 9. Backend API URL

- **Via Nginx Proxy (recommended for browser):** `http://localhost:3000/api` (also versioned at `/api/v1`)
- **Direct Backend Access (for Postman / curl):** `http://localhost:5000` (health check at `http://localhost:5000/api/v1/health`)

### Key Phase 1 Security & Auth Endpoints
- `POST /api/v1/auth/register` — Create agency + `ADMIN` user, set HttpOnly refresh cookie, send verification email
- `POST /api/v1/auth/login` — Authenticate user, set HttpOnly refresh + CSRF cookies, return short-lived `accessToken`
- `POST /api/v1/auth/refresh` — Rotate refresh token atomically (with reuse detection + CSRF check)
- `POST /api/v1/auth/logout` & `POST /api/v1/auth/logout-all` — Revoke current or all sessions and clear cookies
- `GET /api/v1/auth/me` — Return authenticated user, agency, membership role, and verification state
- `GET/POST /api/v1/auth/users`, `PATCH /api/v1/auth/users/:userId/role`, `PATCH /api/v1/auth/users/:userId/status` — Agency team (`ADMIN` + read-only `MANAGER`) & role/suspension management (`ADMIN` only)
- `GET /api/v1/clients/archived` & `PATCH /api/v1/clients/:clientId/restore` — Archived client listing and restoration (`ADMIN` only)
- `GET /api/v1/kanban/board` — Role- and agency-scoped Kanban board tasks, priority/client/assignee filter options, and `hasMore` indicator (`PATCH /api/v1/tasks/:taskId/status` handles column moves)
- `GET /api/v1/calendar/events` & `GET /api/v1/calendar/unscheduled` — Date-range calendar events (`start <= due_date < end`), Admin period overview, and paginated unscheduled tasks (`PATCH /api/v1/tasks/:taskId` handles authorized rescheduling with optimistic `X-Expected-Updated-At` check)
- `GET /api/v1/clients/:clientId/overview` — Client dashboard statistics (`total`, `completed`, `pending`, `inProgress`, `overdue`, `completionPercentage`), upcoming deadlines, recent activity preview, and client metadata
- `GET/POST/PATCH/DELETE /api/v1/clients/:clientId/notes` — Internal agency notes (`newest`/`oldest` sort, pagination, author ownership for `EMPLOYEE`, optimistic `X-Expected-Updated-At` `409` protection)
- `GET /api/v1/clients/:clientId/activity` — Read-only transactional chronological timeline (`all`, `client`, `task`, `note` category filters + pagination)
- `GET/POST/PATCH /api/v1/departments`, `PATCH /api/v1/departments/:departmentId/activate|deactivate` — Department management (`ADMIN` write/lifecycle; agency-scoped read; `EMPLOYEE` scoped to departments of their teams)
- `GET/POST/PATCH /api/v1/teams`, `PATCH /api/v1/teams/:teamId/activate|deactivate` — Organizational teams under departments (`ADMIN`/`MANAGER` create/edit; `ADMIN` activate/deactivate; same-agency department move support)
- `GET/POST/DELETE /api/v1/teams/:teamId/members`, `PATCH /api/v1/teams/:teamId/members/:userId/status`, `GET /api/v1/users/:userId/teams` — Many-to-many team memberships (`ACTIVE`, `INACTIVE`, `REMOVED` history preserved)
- `POST/DELETE /api/v1/teams/:teamId/managers` — Multi-manager assignments for active `ADMIN`/`MANAGER` members without modifying agency role or creating reporting links
- `GET /api/v1/hierarchy/tree`, `GET /api/v1/hierarchy/departments/:departmentId`, `GET /api/v1/hierarchy/teams/:teamId` — Agency-scoped unlimited-depth organization hierarchy tree, department/team hierarchy overlays, and filtering
- `GET /api/v1/hierarchy/users/:userId`, `/manager`, `/reports`, `/ancestors`, `/chain`, `/descendants` — Employee reporting profile, direct reports pagination, and recursive CTE lineage traversal (`EMPLOYEE` restricted to own scope)
- `POST/PATCH/DELETE /api/v1/hierarchy/users/:userId/manager`, `PATCH /api/v1/hierarchy/users/:userId/job-title`, `POST /api/v1/hierarchy/reassign-reports` — `ADMIN`-only cycle-safe reporting management, job-title metadata, and atomic direct-report subtree reassignment
- `POST /api/v1/auth/forgot-password` & `POST /api/v1/auth/reset-password` — One-time hashed password reset + session revocation
- `POST /api/v1/auth/verify-email` & `POST /api/v1/auth/resend-verification` — Email verification workflow

See [SECURITY_ARCHITECTURE.md](SECURITY_ARCHITECTURE.md) for the complete RBAC matrix, cookie/CSRF settings, Brevo email setup, Prisma migration order, rate limiting, and production deployment checklist.

---

## 10. Database Information

- **Engine:** PostgreSQL 17 (`postgres:17-alpine`)
- **Database:** `client_task_tracker`
- **Network Exposure:** Internal only on Docker bridge network `app-network` (`db:5432` is not exposed publicly on the host).
- **Persistent Volume:** Named volume `pgdata` mounted at `/var/lib/postgresql/data`.
- **Fresh Database Initialization (Docker SQL Bootstrap Order):** When `pgdata` is empty on first container boot, PostgreSQL executes `backend/prisma/sql/*.sql` in lexical order:
  1. `001_init_schema.sql` — Core tables (`agencies`, `users`, `clients`, `tasks`, `task_dependencies`), composite FKs, and base indexes
  2. `002_level2_indexes.sql` — Client pagination partial index (`idx_clients_agency_active_created`) and `pg_trgm` GIN index (`idx_clients_name_trgm`)
  3. `003_phase1_auth_security.sql` — Multi-role normalization, email verification columns, `agency_memberships`, `sessions`, `password_reset_tokens`, `email_verification_tokens`, and `security_events`
  4. `004_tasks_priority_and_calendar_indexes.sql` — `tasks.priority`, `chk_tasks_priority`, and calendar partial indexes (`idx_tasks_agency_assignee_due`, `idx_tasks_agency_unscheduled`)
  5. `005_client_notes.sql` — `client_notes` table, composite tenant FKs, non-empty check constraint, and index
  6. `006_activity_logs.sql` — `activity_logs` table, `CASCADE`/`SET NULL` composite FKs, category check constraint, and composite indexes
  7. `007_agency_membership_foundation.sql` — Enforces authoritative `agency_memberships` (`fk_memberships_user_agency`, `uq_membership_user`, `uq_membership_id_agency`) after backfilling and removes the duplicate `users.role` column
  8. `008_departments_and_teams.sql` — Adds `departments`, `teams`, `team_memberships`, and `team_managers` with composite tenant FKs (`ON DELETE RESTRICT`) and unique constraints
  9. `009_reporting_hierarchy.sql` — Adds self-referencing `agency_memberships.reports_to_membership_id` (`fk_memberships_reports_to`, `chk_memberships_no_self_report`), `job_title`, reporting indexes, and nullable `activity_logs.client_id` for `hierarchy` audit events
- **SQL Bootstrap vs Prisma Migrations:** `backend/prisma/sql/` initializes **empty Docker volumes** via `/docker-entrypoint-initdb.d/`, while `backend/prisma/migrations/` (`0000`–`0009`) tracks incremental Prisma schema evolution (`_prisma_migrations`). Because Docker `/docker-entrypoint-initdb.d/` initializes schemas without populating `_prisma_migrations`, **`prisma migrate deploy` is intentionally not run automatically on backend startup**: running it blindly against an existing non-empty `pgdata` volume fails with Prisma `P3005`.
- **Existing Database Volumes:** PostgreSQL ignores `/docker-entrypoint-initdb.d/` once `pgdata` already contains data. Existing volumes keep all stored data across restarts (`docker compose down` / `docker compose up --build -d`); to apply missed DDL without wiping data, run the additive idempotent `.sql` scripts (`004`–`009`) directly against the running `db` container via `psql` (or baseline `_prisma_migrations` explicitly before using `prisma migrate deploy`).

---

## 11. Check Container Status

```bash
docker compose ps
```

---

## 12. View Logs

```bash
# Follow logs from all services
docker compose logs -f

# Follow logs for a single service (db, backend, or frontend)
docker compose logs -f backend
```

---

## 13. Stop Containers

```bash
# Stop running containers while keeping them and the database volume
docker compose stop
```

---

## 14. Restart Containers

```bash
docker compose restart
```

---

## 15. Remove Containers

```bash
# Stop and remove containers + network (preserves pgdata database volume)
docker compose down
```

---

## 16. Reset Database With a Fresh Volume

```bash
# Stop containers AND delete the pgdata volume, then rebuild and reinitialize from scratch
docker compose down -v
docker compose up --build -d
```

---

## 17. Run Automated Tests

Automated backend Jest + Supertest suites (including `tests/clients.test.js`, `tests/tasks.test.js`, `tests/kanban.test.js`, `tests/calendar.test.js`, `tests/client-workspace.test.js`, `tests/auth-isolation.test.js`, `tests/dependencies.test.js`, `tests/overdue.test.js`, `tests/refresh-session.test.js`, `tests/rbac.test.js`, `tests/rbac-unit.test.js`, `tests/rbac-edge-cases.test.js`, `tests/password-reset.test.js`, `tests/email-verification.test.js`, `tests/security-hardening.test.js`, `tests/validation.test.js`, `tests/membership-foundation.test.js`, `tests/departments-teams.test.js`, `tests/reporting-hierarchy.test.js`, `tests/client-access.test.js`, and `tests/task-assignment.test.js`) run against PostgreSQL configured in `Problem-4/backend/.env`:

```bash
cd Problem-4/backend
npm install
npx prisma migrate deploy --config prisma7.config.js
npm test
```

### Development Sample Seed (Optional, Dev Only)
Run the idempotent development-only seed script (refuses `NODE_ENV=production`) by supplying a temporary local password via `DEV_SEED_PASSWORD`:

```bash
cd Problem-4/backend
DEV_SEED_PASSWORD="<choose-a-strong-dev-password>" npm run seed
```

To run frontend Vitest tests, lint, and verify the production bundle:
```bash
cd Problem-4/frontend
npm install
npm test
npm run lint
npm run build
```

### Brevo Email Setup (Production)
Set `EMAIL_PROVIDER=brevo`, `BREVO_API_KEY=<your-brevo-v3-api-key>`, `EMAIL_FROM_ADDRESS=<verified-sender>`, `EMAIL_FROM_NAME="Client Task Tracker"`, and `APP_BASE_URL=https://your-frontend-domain` in `.env`. In local development (`EMAIL_PROVIDER=console`), emails are logged with status and message IDs without exposing raw tokens.

---

## 17B. Phase 7 Analytics & Reporting Endpoints

- `GET /api/v1/analytics/agency` (`ADMIN` only): agency KPIs (`activeClients`, `activeEmployees`, `activeDepartments`, `activeTeams`), deduplicated task totals, completion/overdue rates, status & priority distributions, and paginated overdue/due-soon task lists.
- `GET /api/v1/analytics/performance`: role-scoped task performance metrics and distributions filterable by `start_date`, `end_date`, `due_soon_days`, `department_id`, `team_id`, `client_id`, `assigned_to`, `status`, and `priority`.
- `GET /api/v1/analytics/departments` and `GET /api/v1/analytics/departments/:departmentId`: active department rollups separating team-assigned tasks from member-assigned tasks while deduplicating tasks assigned to multiple teams inside the same department (`multiDepartmentOverlapCount` tracks cross-department overlaps).
- `GET /api/v1/analytics/teams` and `GET /api/v1/analytics/teams/:teamId`: active team analytics showing team managers, active members' individual responsibilities, and `unassignedIndividualCount` separately from team assignment totals.
- `GET /api/v1/analytics/employees` and `GET /api/v1/analytics/employees/:userId`: assigned workload vs. `createdActivity.totalCreated` (blocked for `VIEWER`, self-only for `EMPLOYEE`, and managed-team/reporting-hierarchy-scoped for `MANAGER`).
- `GET /api/v1/analytics/clients` and `GET /api/v1/analytics/clients/:clientId`: Phase 5 access-enforced client delivery analytics, upcoming deadlines, and overdue tasks.
- `GET /api/v1/analytics/filters`: role-scoped dropdown options for analytics filtering.

---

## 17C. Agency Relationship Explorer & Organization Graph (Graph Phases 1 & 2)

- `GET /api/v1/graph/organization/overview`: Returns a bounded, deterministic organization overview (`agency`, `department`, `team`, plus matching `employee` nodes when searching/filtering by `search`, `job_title`, `role`, `team_id`, or `entity_types`). Supports `department_id`, `team_id`, `job_title`, `role`, `status` (`ACTIVE`/`INACTIVE`/`ALL`), `include_teams`, `max_nodes`, `max_edges`, `page`, and `limit`.
- `GET /api/v1/graph/organization/departments/:departmentId/expand`: Progressively expands an agency department into its teams (`contains_team`), active team managers (`manages_team`), and authorized employees (`belongs_to_team`, `reports_to`).
- `GET /api/v1/graph/organization/teams/:teamId/expand`: Progressively expands a team into its parent department (`contains_team`), team managers (`manages_team`), team members (`belongs_to_team`), and authorized reporting lines (`reports_to`).
- `GET /api/v1/graph/organization/employees/:userId/expand`: Progressively expands an employee's reporting manager (`reports_to`), direct reports (`reports_to`), team memberships (`belongs_to_team`), managed teams (`manages_team`), and parent departments (`contains_team`).
- `GET /api/v1/graph/overview`, `GET /api/v1/graph/nodes/:nodeId`, `GET /api/v1/graph/nodes/:nodeId/neighbors`, and `GET /api/v1/graph/nodes/:nodeId/details`: Phase 1 graph endpoints and entity-specific metadata inspection using stable typed graph IDs (`agency:<id>`, `department:<id>`, `team:<id>`, `employee:<id>`).

---

## 18. Common Troubleshooting

- **Port `3000` or `5000` already in use:** Change `FRONTEND_PORT` or `BACKEND_PORT` in `Problem-4/.env` (and update `CORS_ORIGIN` to match `http://localhost:<FRONTEND_PORT>`), then run `docker compose up -d`.
- **`JWT_SECRET must be set in .env` error:** Make sure you copied `.env.example` to `.env` inside `Problem-4/` before running `docker compose up`.
- **Backend cannot connect to PostgreSQL:** Check `docker compose ps` and `docker compose logs db`. If you changed `POSTGRES_USER` or `POSTGRES_PASSWORD` after already creating `pgdata`, run `docker compose down -v && docker compose up --build -d`.
- **Nginx returns `502 Bad Gateway` on `/api/*`:** The `backend` container may have restarted or failed; run `docker compose logs backend` to inspect startup errors.
- **Database tables missing after editing SQL scripts:** `/docker-entrypoint-initdb.d/` runs only when `pgdata` is empty. Run `docker compose down -v && docker compose up --build -d` to reinitialize cleanly.
