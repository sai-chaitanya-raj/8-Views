# Docker Implementation Guide — Problem 4 (Client Task Tracker)

This document explains how **Problem-4** was Dockerized for local development, recruiter evaluation, and technical interview walkthroughs—without modifying any business logic or other problems in the repository.

---

## A. Original Architecture (Before Dockerization)

Before Dockerization, running **Problem-4** required manual host setup across three separate processes:

1. **PostgreSQL 17 (Host Service):** A locally installed PostgreSQL 17 instance listening on `localhost:5432` with the `client_task_tracker` database, five tables (`agencies`, `users`, `clients`, `tasks`, `task_dependencies`), and indexes created manually via pgAdmin/`psql`.
2. **Backend (`Problem-4/backend`):** Node.js + Express 5 running directly on `localhost:5000`. It loaded `Problem-4/backend/.env` (`DATABASE_URL` pointing to `localhost:5432`) and used **Prisma 7** (`@prisma/client` + `@prisma/adapter-pg` + `pg`) configured via `prisma7.config.js` and `prisma/schema.prisma`.
3. **Frontend (`Problem-4/frontend`):** React 19 + Vite running on `localhost:5173`. In `src/api/apiClient.js`, `VITE_API_URL` defaulted to `http://localhost:5000/api`, relying on Express CORS (`CORS_ORIGIN=http://localhost:5173`) to allow cross-origin requests.

---

## B. Docker Architecture

With Docker Compose (`Problem-4/compose.yaml`), all three tiers run as isolated, reproducible containers on a dedicated bridge network (`app-network`):

```mermaid
flowchart LR
    Browser["User / Recruiter Browser"] -->|"HTTP :3000"| Frontend["frontend container\n(nginx:1.27-alpine)"]
    Frontend -->|"Static React/Vite bundle\n(try_files SPA fallback)"| Browser
    Frontend -->|"/api/* proxy_pass\nhttp://backend:5000/api/"| Backend["backend container\n(node:22-alpine + Express 5 + Prisma 7)"]
    Dev["Postman / API Client\n(optional direct access)"] -->|"HTTP :5000"| Backend
    Backend -->|"PostgreSQL TCP :5432\n(Docker DNS: db)"| DB["db container\n(postgres:17-alpine)"]
    DB <-->|"Named Volume"| PGData[("pgdata\n/var/lib/postgresql/data")]
    InitSQL["backend/prisma/sql/\n001..006 bootstrap SQL scripts"] -.->|"First boot only\n(/docker-entrypoint-initdb.d)"| DB
```

### How Containers Communicate
- **Browser → `frontend` (`localhost:3000`):** The browser loads the static Vite React bundle from Nginx on port `3000`. Because the frontend image is built with `ARG VITE_API_URL=/api`, API calls go to `/api/...` on the same origin (`http://localhost:3000/api/...`).
- **`frontend` → `backend` (`http://backend:5000/api/`):** Nginx matches `location /api/` and forwards requests to the `backend` service over Docker's internal DNS (`backend` resolves to the backend container IP).
- **`backend` → `db` (`db:5432`):** The backend receives `DATABASE_URL=postgresql://${POSTGRES_USER}:${POSTGRES_PASSWORD}@db:5432/${POSTGRES_DB}` via Compose environment variables, connecting to `db` instead of `localhost`.
- **Database Isolation:** `db` does **not** publish port `5432` to the host machine (`ports` omitted), so PostgreSQL is reachable only by containers on `app-network`.
- **Direct API Access (Optional):** `backend` still publishes `${BACKEND_PORT:-5000}:5000` so recruiters or developers can also test endpoints directly with Postman or `curl` if desired.

---

## C. Every Created and Modified File

| File | Purpose | Why It Was Needed |
|---|---|---|
| `Problem-4/backend/.dockerignore` | Excludes `node_modules`, `.env`, `tests`, logs, and AI tool folders from backend build context | Keeps image builds fast and prevents leaking local `.env` secrets or host `node_modules` into the container |
| `Problem-4/backend/Dockerfile` | Multi-stage `node:22-alpine` build generating Prisma 7 Client and running `src/server.js` as user `node` | Avoids Node `>=22` engine warnings from `@prisma/streams-local`, copies `.prisma` client artifacts into a slim production image, and adds a `/api/health` healthcheck |
| `Problem-4/frontend/.dockerignore` | Excludes `node_modules`, `dist`, `.env`, and editor folders from frontend build context | Prevents stale local builds or `node_modules` from slowing down Docker context transfer |
| `Problem-4/frontend/nginx.conf` | Serves React static assets, handles SPA routes, and reverse-proxies `/api/` to `backend:5000` | Eliminates hardcoded `localhost` URLs in production and enables single-origin routing + React Router fallback |
| `Problem-4/frontend/Dockerfile` | Multi-stage build: compiles Vite app with `VITE_API_URL=/api` (`node:22-alpine`) and serves via `nginx:1.27-alpine` | Ships only tiny static HTML/CSS/JS assets and Nginx (~few MB) instead of shipping Node/Vite build tools |
| `Problem-4/.env.example` | Safe environment variable template for PostgreSQL, JWT, CORS, and host ports | Lets a recruiter copy `.env.example` to `.env` in seconds without exposing real credentials |
| `Problem-4/compose.yaml` | Defines `db`, `backend`, `frontend`, `pgdata` volume, and `app-network` with startup health ordering | Orchestrates the entire 3-tier stack with one command (`docker compose up --build -d`) |
| `Problem-4/DOCKER_IMPLEMENTATION.md` | Full technical documentation of the Dockerization process | Documents architecture, decisions, test verification, and interview walkthrough notes |
| `Problem-4/README.md` | Recruiter-facing quick-start and operations guide (kept untracked as requested) | Gives clear setup, URL, log, reset, and troubleshooting commands |

*(No existing application source files in `src/`, `prisma/`, or other problems were modified.)*

### Key Nginx Directives Explained (`Problem-4/frontend/nginx.conf`)
- `listen 80;` — Nginx listens on port `80` inside the container (mapped to `${FRONTEND_PORT:-3000}` on the host).
- `root /usr/share/nginx/html;` & `index index.html;` — Points Nginx to the compiled Vite `dist/` output copied during the Docker build.
- `location /api/ { proxy_pass http://backend:5000/api/; }` — Forwards every `/api/...` request to the `backend` container over Docker DNS. Keeping the trailing slash on both `/api/` and `http://backend:5000/api/` preserves the full API path (e.g., `/api/clients?page=1` → `http://backend:5000/api/clients?page=1`).
- `proxy_set_header Host $host;`, `X-Real-IP`, `X-Forwarded-For`, `X-Forwarded-Proto` — Passes client host/IP/protocol metadata to Express.
- `location /assets/ { expires 1y; add_header Cache-Control "public, immutable"; }` — Aggressively caches content-hashed Vite JS/CSS bundles.
- `location / { try_files $uri $uri/ /index.html; }` — Serves exact files if present, or falls back to `index.html` so client-side React routes work even on page refresh.

---

## D. Implementation Steps

1. **Inspected Existing Code & Git State:** Verified `git status`, branch (`main`), remote (`origin`), `prisma/schema.prisma`, `prisma7.config.js`, `prisma/sql/001_init_schema.sql`, `002_level2_indexes.sql`, `src/app.js`, and `frontend/src/api/apiClient.js`.
2. **Prepared Backend Containerization:** Created `backend/.dockerignore` and tested `npx prisma generate --config prisma7.config.js` inside a multi-stage `node:22-alpine` `backend/Dockerfile`.
3. **Prepared Frontend + Nginx Reverse Proxy:** Created `frontend/.dockerignore`, wrote `frontend/nginx.conf` (SPA fallback + `/api/` proxy to `backend:5000`), and verified `frontend/Dockerfile` building with `ARG VITE_API_URL=/api`.
4. **Created Environment Template & Compose Stack:** Added `Problem-4/.env.example` (verifying root `.gitignore` ignores `Problem-4/.env`) and `Problem-4/compose.yaml` mounting `backend/prisma/sql` into `/docker-entrypoint-initdb.d:ro` on `postgres:17-alpine`.
5. **Validated Fresh Volume & End-to-End Flows:** Brought up the stack from a fresh volume (`docker compose down -v && docker compose up --build -d`), verified automatic execution of `001_init_schema.sql` and `002_level2_indexes.sql`, ran end-to-end functional checks through Nginx, tested persistence across `docker compose restart`, and re-ran backend Jest tests and frontend production build.
6. **Committed Incrementally:** Committed and pushed every file individually with descriptive messages.

---

## E. Important Docker Concepts Applied to This Project

- **Dockerfile:** Recipe used to build reproducible images (`Problem-4/backend/Dockerfile` and `Problem-4/frontend/Dockerfile`).
- **Docker Image:** Immutable filesystem snapshot created by `docker build` (e.g., `problem-4-backend`, `problem-4-frontend`, `postgres:17-alpine`).
- **Docker Container:** Running instance of an image (`problem-4-db-1`, `problem-4-backend-1`, `problem-4-frontend-1`).
- **Docker Compose (`compose.yaml`):** Orchestrator that builds/pulls images, injects env vars, creates `app-network` and `pgdata`, and enforces startup order (`depends_on: condition: service_healthy`).
- **Docker Volumes (`pgdata` + bind mount):** Named volume `pgdata` persists PostgreSQL data across `down`/`restart`; the read-only bind mount `./backend/prisma/sql:/docker-entrypoint-initdb.d:ro` initializes schema and indexes only on first boot when `pgdata` is empty.
- **Docker Networks (`app-network`):** Private bridge network enabling container-to-container DNS resolution (`backend` talking to `db:5432` and `frontend` proxying to `backend:5000`) without exposing `db` on the host.
- **Health Checks:** `pg_isready` on `db`, `fetch('http://127.0.0.1:5000/api/health')` on `backend`, and `wget` on `frontend` ensure dependent containers wait until dependencies are actually ready to accept traffic.
- **Multi-Stage Builds:** Separates heavy build tools (`prisma` CLI in backend builder, Vite/npm in frontend builder) from minimal production runtime images (`node:22-alpine` with `--omit=dev`, `nginx:1.27-alpine`).
- **Nginx Reverse Proxy:** Exposes one clean entry point (`localhost:3000`) that serves static assets and forwards `/api/` traffic internally to `backend:5000`.
- **Environment Variables:** Loaded from `Problem-4/.env` by Compose so credentials and secrets stay out of Git and Dockerfiles.

---

## F. Commands Used

- `docker compose config` — Validates `compose.yaml` syntax and interpolated environment variables before starting containers.
- `docker compose up --build -d` — Builds backend/frontend images, pulls `postgres:17-alpine`, creates volume/network, and starts services in detached mode.
- `docker compose ps` — Displays running status, port mappings, and health check state (`healthy`) for all services.
- `docker compose exec -T db psql -U postgres -d client_task_tracker -c "\dt" -c "\di"` — Inspects PostgreSQL tables and indexes inside the running `db` container.
- `docker compose restart db backend` — Restarts database and backend containers to verify volume persistence.
- `docker compose down -v --remove-orphans` — Stops containers and removes the `pgdata` volume to test a completely clean first-time initialization.
- `npm test` (in `Problem-4/backend`) — Runs all Jest + Supertest integration test suites.
- `npm run build` (in `Problem-4/frontend`) — Verifies the Vite production bundle compiles cleanly.

---

## G. Git History

| Order | File | Commit Message | Hash | Push Status |
|---|---|---|---|---|
| 1 | `Problem-4/backend/.dockerignore` | `Add backend .dockerignore to exclude node_modules and secrets` | `512ca16` | Pushed to `origin/main` |
| 2 | `Problem-4/backend/Dockerfile` | `Add backend Dockerfile for production container` | `39c672e` | Pushed to `origin/main` |
| 3 | `Problem-4/frontend/.dockerignore` | `Add frontend .dockerignore to keep Docker build context lean` | `8268a97` | Pushed to `origin/main` |
| 4 | `Problem-4/frontend/nginx.conf` | `Configure Nginx to serve React and proxy API requests` | `4af5e1b` | Pushed to `origin/main` |
| 5 | `Problem-4/frontend/Dockerfile` | `Add multi-stage frontend Dockerfile using Vite and Nginx` | `3e1119a` | Pushed to `origin/main` |
| 6 | `Problem-4/.env.example` | `Add example environment variables for Docker Compose setup` | `d153630` | Pushed to `origin/main` |
| 7 | `Problem-4/compose.yaml` | `Add Docker Compose services for the application` | `2030cdd` | Pushed to `origin/main` |
| 8 | `Problem-4/DOCKER_IMPLEMENTATION.md` | Committed individually after test verification | — | — |

*(Note: `Problem-4/README.md` was created last and intentionally left untracked.)*

---

## H. Testing

| Check | Command / Scope | Observed Result |
|---|---|---|
| Compose validation | `docker compose config` | Validated `db`, `backend`, `frontend`, `pgdata`, and `app-network` |
| Fresh volume startup | `docker compose down -v --remove-orphans; docker compose up --build -d` | `db` healthy, `backend` healthy, `frontend` healthy |
| DB initialization | `docker compose exec -T db psql -U postgres -d client_task_tracker -c "\dt" -c "\di"` | All 5 tables (`agencies`, `users`, `clients`, `tasks`, `task_dependencies`) and 18 indexes/constraints (including `idx_clients_agency_active_created` and `idx_clients_name_trgm`) created |
| Frontend & SPA fallback | `GET http://localhost:3000/` and `GET http://localhost:3000/some/spa/route` | Both returned HTTP `200` |
| API via Nginx & Direct | `GET http://localhost:3000/api/health` and `GET http://localhost:5000/api/health` | Both returned `success: true`, `"Client Task Tracker API is running"` |
| E2E business flows via Nginx | Node `fetch` script against `http://localhost:3000/api` | Verified unauth `401`, register/login/me, cross-agency isolation (`404`), client validation/CRUD/search/pagination/archive, task validation (`2026-02-30` → `400`), dependencies, loop rejection (`400`), `in_progress` prerequisite guard (`400` → `200`), and overdue dashboard |
| Persistence across restart | `docker compose restart db backend` + login & `GET /api/clients` | `PERSISTED_CLIENTS=2`; all containers returned `healthy` |
| Backend Jest suite | `npm test` (`Problem-4/backend`) | **5/5 suites, 15/15 tests passed** (`7.505s`) |
| Frontend Vite build | `npm run build` (`Problem-4/frontend`) | Built 26 modules cleanly (`276ms`) |

**Limitations:** The Jest suite runs on the host against the host `.env` PostgreSQL instance (not inside the stripped production backend container, since `tests/` and `jest`/`supertest` `devDependencies` are intentionally excluded from the production Docker image).

---

## I. Troubleshooting

- **Port already in use (`3000` or `5000`):** Update `FRONTEND_PORT` or `BACKEND_PORT` in `Problem-4/.env` (and update `CORS_ORIGIN` to match `http://localhost:<FRONTEND_PORT>`), or stop the conflicting local process.
- **Database connection refused:** Ensure `DATABASE_URL` inside `compose.yaml` uses host `db` (not `localhost`), and that `backend` has `depends_on: db: condition: service_healthy`.
- **PostgreSQL not healthy:** Run `docker compose logs db` to check if `POSTGRES_PASSWORD` or `POSTGRES_USER` mismatches an existing `pgdata` volume. If credentials changed after first creation, reset with `docker compose down -v` and `docker compose up --build -d`.
- **Prisma Client generation failure:** In Prisma 7, `npx prisma generate --config prisma7.config.js` must run before `npm ci --omit=dev` strips `prisma`, and `node_modules/.prisma` must be copied into the runtime stage.
- **Nginx returning `502 Bad Gateway`:** Check `docker compose ps` and `docker compose logs backend`—`502` occurs when Nginx forwards `/api/` to `http://backend:5000/api/` while the backend container is down or crashed.
- **Missing environment variables:** Compose requires `JWT_SECRET` in `Problem-4/.env` (`cp .env.example .env`). Without `.env`, Compose fails fast with `JWT_SECRET must be set in .env`.
- **PostgreSQL Initialization, SQL Bootstrap vs Prisma Migrations & Existing Volumes:**
  - **Fresh initialization order:** `compose.yaml` mounts `./backend/prisma/sql` read-only at `/docker-entrypoint-initdb.d`. On an empty `pgdata` volume, PostgreSQL executes `001_init_schema.sql`, `002_level2_indexes.sql`, `003_phase1_auth_security.sql`, `004_tasks_priority_and_calendar_indexes.sql`, `005_client_notes.sql`, `006_activity_logs.sql`, `007_agency_membership_foundation.sql`, `008_departments_and_teams.sql`, `009_reporting_hierarchy.sql`, `010_client_ownership_and_access.sql`, and `011_task_team_assignments.sql` in alphanumeric order so all 19 tables, composite FKs, check constraints, and indexes match `prisma/schema.prisma`.
  - **SQL bootstrap vs Prisma migrations:** `backend/prisma/sql/` is used by PostgreSQL's Docker init entrypoint on empty volumes (and does not create `_prisma_migrations`), whereas `backend/prisma/migrations/` (`0000`–`0011`) is Prisma's versioned migration history for host/managed DBs initialized via Prisma Migrate.
  - **Why `prisma migrate deploy` is not run automatically on container startup:** The production `backend` stage strips `devDependencies` (including the `prisma` CLI) and runs `node src/server.js`. Even with the CLI present, running `prisma migrate deploy` automatically against an existing Docker `pgdata` volume initialized via `sql/` (without `_prisma_migrations`) fails with Prisma error `P3005` ("The database schema is not empty").
  - **Existing volume handling:** When `pgdata` already exists, `/docker-entrypoint-initdb.d` is skipped cleanly to preserve data. Existing volumes can apply newer idempotent scripts (`004`–`011`) directly via `psql` without data loss (or explicitly baseline `0000`–`0011` via `prisma migrate resolve --applied` before adopting `prisma migrate deploy`).
- **Database initialization scripts did not re-run:** PostgreSQL's `/docker-entrypoint-initdb.d/` runs **only** when `pgdata` is empty. To re-run all bootstrap scripts cleanly on a disposable setup, reset the volume with `docker compose down -v` and start again (never run `-v` against data you want to keep).
