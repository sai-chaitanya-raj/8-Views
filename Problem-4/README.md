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
- `POST /api/v1/auth/forgot-password` & `POST /api/v1/auth/reset-password` — One-time hashed password reset + session revocation
- `POST /api/v1/auth/verify-email` & `POST /api/v1/auth/resend-verification` — Email verification workflow

See [SECURITY_ARCHITECTURE.md](SECURITY_ARCHITECTURE.md) for the complete RBAC matrix, cookie/CSRF settings, Brevo email setup, Prisma migration order, rate limiting, and production deployment checklist.

---

## 10. Database Information

- **Engine:** PostgreSQL 17 (`postgres:17-alpine`)
- **Database:** `client_task_tracker`
- **Network Exposure:** Internal only on Docker bridge network `app-network` (`db:5432` is not exposed publicly on the host).
- **Persistent Volume:** Named volume `pgdata` mounted at `/var/lib/postgresql/data`.
- **Automatic Initialization:** `backend/prisma/sql/001_init_schema.sql` (5 tables, composite FKs, base indexes) and `002_level2_indexes.sql` (`idx_clients_agency_active_created` partial index + `pg_trgm` GIN index `idx_clients_name_trgm`) execute automatically **only on first boot** when `pgdata` is empty.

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

Automated backend Jest + Supertest suites (`tests/clients.test.js`, `tests/tasks.test.js`, `tests/kanban.test.js`, `tests/calendar.test.js`, `tests/client-workspace.test.js`, `tests/auth-isolation.test.js`, `tests/dependencies.test.js`, `tests/overdue.test.js`, `tests/refresh-session.test.js`, `tests/rbac.test.js`, `tests/rbac-unit.test.js`, `tests/rbac-edge-cases.test.js`, `tests/password-reset.test.js`, `tests/email-verification.test.js`, `tests/security-hardening.test.js`, `tests/validation.test.js`) run against PostgreSQL configured in `Problem-4/backend/.env`:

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

## 18. Common Troubleshooting

- **Port `3000` or `5000` already in use:** Change `FRONTEND_PORT` or `BACKEND_PORT` in `Problem-4/.env` (and update `CORS_ORIGIN` to match `http://localhost:<FRONTEND_PORT>`), then run `docker compose up -d`.
- **`JWT_SECRET must be set in .env` error:** Make sure you copied `.env.example` to `.env` inside `Problem-4/` before running `docker compose up`.
- **Backend cannot connect to PostgreSQL:** Check `docker compose ps` and `docker compose logs db`. If you changed `POSTGRES_USER` or `POSTGRES_PASSWORD` after already creating `pgdata`, run `docker compose down -v && docker compose up --build -d`.
- **Nginx returns `502 Bad Gateway` on `/api/*`:** The `backend` container may have restarted or failed; run `docker compose logs backend` to inspect startup errors.
- **Database tables missing after editing SQL scripts:** `/docker-entrypoint-initdb.d/` runs only when `pgdata` is empty. Run `docker compose down -v && docker compose up --build -d` to reinitialize cleanly.
