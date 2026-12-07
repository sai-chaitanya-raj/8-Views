# Approach, Architecture & Complexity Analysis

## 1. Problem 4 — Client Task Tracker Architecture

### Code Structure & Where Business Rules Live
The backend (`Problem-4/backend/src/`) follows a layered architecture:
- **Routes (`routes/`)**: Declare endpoints and compose middleware (`authenticate`, `validate`).
- **Validations (`validations/`)**: Zod schemas validate payloads and query params (`createTaskSchema`, `createClientSchema`, `listClientsQuerySchema`), rejecting empty/whitespace strings, invalid calendar dates like `2026-02-30`, and invalid enums with `400` before reaching controllers.
- **Controllers (`controllers/`)**: Extract `req.user.agencyId` and validated params/bodies, call services, and serialize `BigInt` IDs cleanly to strings.
- **Services (`services/`)**: **All domain and business rules live here**, including:
  - Soft-archiving (`archived_at` filtering so archived clients never appear in active reads or accept new tasks).
  - Transactional agency + admin registration (`prisma.$transaction`).
  - Task dependency **BFS cycle detection** (`wouldCreateCycle`).
  - Status transition enforcement (`assertPrerequisitesDone` blocks marking a task `in_progress` or `done` until all prerequisite tasks are `done`).
  - Overdue task filtering and `daysOverdue` calculation.

---

### Multi-Agency Data Isolation Guarantee
Two agencies share the same PostgreSQL database (`client_task_tracker`) and Express application. Isolation is enforced at **three layers**:

1. **JWT Authentication (`auth.middleware.js`)**: Login/register signs `{ userId, agencyId, role }` into a JWT. Routes do **not** accept `agencyId` from URL parameters, query strings, or request bodies. Controllers exclusively read `req.user.agencyId`.
2. **Service-Layer Scoping (`services/`)**: Every read, count, and update filters by `agency_id = req.user.agencyId` (including compound `where: { id_agency_id: { id, agency_id: agencyId } }` on updates). If Agency A guesses Agency B's `clientId` or `taskId`, the query returns `null`, and the API responds with `404` without revealing whether the record exists.
3. **Database-Level Defense-in-Depth (`schema.prisma` / PostgreSQL)**: Composite unique constraints (`UNIQUE (id, agency_id)`) and composite foreign keys on `tasks` and `task_dependencies` physically prevent cross-agency references even at the SQL layer.

---

### 50,000-Client Pagination & Indexing Rationale
To keep client listing and search fast at 50,000+ rows, we added two indexes in `Problem-4/backend/prisma/sql/002_level2_indexes.sql` on top of the initial schema indexes:

1. **Partial Composite Index (`idx_clients_agency_active_created`)**:
   ```sql
   CREATE INDEX IF NOT EXISTS idx_clients_agency_active_created
     ON clients (agency_id, created_at DESC, id DESC)
     WHERE archived_at IS NULL;
   ```
   - *Why:* `GET /api/clients` always filters `WHERE agency_id = $1 AND archived_at IS NULL` and orders by `created_at DESC, id DESC`. A partial index excludes archived records and matches both the filter and sort order, eliminating full-table sorts.
2. **Trigram GIN Index (`idx_clients_name_trgm`)**:
   ```sql
   CREATE EXTENSION IF NOT EXISTS pg_trgm;
   CREATE INDEX IF NOT EXISTS idx_clients_name_trgm
     ON clients USING GIN (name gin_trgm_ops);
   ```
   - *Why:* Name search performs case-insensitive substring matching (`ILIKE '%term%'`). Standard B-tree indexes cannot accelerate leading-wildcard `%term%` patterns.

---

### Task Dependency Cycle Detection & Status Guard
- **Cycle Detection (`wouldCreateCycle` in `task.service.js`)**:
  - When adding dependency `taskId -> dependsOnTaskId` ("`taskId` depends on `dependsOnTaskId`"), we first reject self-dependencies (`taskId === dependsOnTaskId`) and cross-agency task IDs (`404`).
  - We then build an adjacency list of existing dependencies within that agency and run **Breadth-First Search (BFS)** starting from `dependsOnTaskId`. If `taskId` is reachable, adding the edge would form a cycle (`A -> B -> ... -> A`) and is rejected with `400`.
  - **Complexity:** $O(V + E)$ time and $O(V + E)$ space, where $V$ is tasks in the agency and $E$ is dependency edges.
- **Status Guard (`assertPrerequisitesDone`)**:
  - Moving a task to `in_progress` or `done` checks all direct prerequisites in `task_dependencies`. If any prerequisite has `status !== 'done'`, the transition is rejected with `400` listing the incomplete prerequisite task titles.

---

### Level 4 Choice: Overdue Tasks Dashboard
- **Overdue Tasks Dashboard (`GET /api/tasks/overdue` + `OverdueDashboard.jsx`)**: Gives agency managers immediate visibility into incomplete tasks (`status != 'done'`) past `due_date` grouped by active client, leveraging the existing `idx_tasks_due_date` (`(agency_id, due_date)`) index.

---

## 2. Problem 1 — Complexity Analysis

- **Level 1 (`suspiciousLogins.js` — `hasSuspiciousLogin`)**:
  - Sorted timestamps input; checks `times[i + 2] - times[i] <= 600` using a fixed 3-element sliding window.
  - **Time:** $O(n)$ | **Space:** $O(1)$
- **Level 2 (`suspiciousLoginsMulti.js` — `findSuspiciousUsers`)**:
  - Groups `{ userId, at }` events into a `Map`, sorts each user's timestamps, and runs `hasSuspiciousLogin`.
  - **Time:** $O(n \log n)$ (dominated by per-user sorting) | **Space:** $O(n)$
- **Level 3 (`suspiciousLoginsOnline.js` — `SuspiciousLoginDetector`)**:
  - Maintains per-user `{ timestamps, head, wasSuspicious }` and advances `head` lazily past `at - windowSeconds` (avoiding `Array.shift()` $O(n)$ reindexing).
  - **Time:** Amortized $O(1)$ per `processLogin` call | **Space:** $O(n)$ across retained timestamps

---

## 3. AI-Assisted Development

Antigravity was used as a development assistant during selected stages of the project to improve development efficiency and code quality.

Its assistance included:

- Exploring implementation approaches and technical solutions for frontend and backend development.
- Reviewing existing code and suggesting improvements in structure, readability, and maintainability.
- Identifying potential edge cases and suggesting additional validation scenarios.
- Assisting with debugging, refining implementations, and evaluating alternative solutions.
- Supporting the development and refinement of test cases to improve application reliability.

The development process involved working with AI-generated suggestions, evaluating their relevance to the project requirements, integrating suitable improvements, and testing the resulting functionality.

All application components were executed and evaluated locally against PostgreSQL 17.
