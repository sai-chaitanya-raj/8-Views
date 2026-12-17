CREATE TABLE IF NOT EXISTS agencies (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  agency_id BIGINT NOT NULL,
  name VARCHAR(150) NOT NULL,
  email VARCHAR(255) NOT NULL,
  password_hash TEXT NOT NULL,
  role VARCHAR(20) NOT NULL DEFAULT 'member',
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_users_agency FOREIGN KEY (agency_id) REFERENCES agencies(id) ON UPDATE NO ACTION,
  CONSTRAINT uq_users_agency_email UNIQUE (agency_id, email),
  CONSTRAINT uq_users_id_agency UNIQUE (id, agency_id),
  CONSTRAINT chk_users_role CHECK (role IN ('admin', 'member'))
);

CREATE TABLE IF NOT EXISTS clients (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  agency_id BIGINT NOT NULL,
  name VARCHAR(150) NOT NULL,
  email VARCHAR(255),
  phone VARCHAR(20),
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  archived_at TIMESTAMPTZ(6),
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_clients_agency FOREIGN KEY (agency_id) REFERENCES agencies(id) ON UPDATE NO ACTION,
  CONSTRAINT uq_clients_id_agency UNIQUE (id, agency_id),
  CONSTRAINT chk_clients_status CHECK (status IN ('active', 'paused'))
);

CREATE TABLE IF NOT EXISTS tasks (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  agency_id BIGINT NOT NULL,
  client_id BIGINT NOT NULL,
  assigned_to BIGINT,
  created_by BIGINT NOT NULL,
  title VARCHAR(200) NOT NULL,
  description TEXT,
  due_date DATE,
  status VARCHAR(20) NOT NULL DEFAULT 'todo',
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_tasks_client FOREIGN KEY (client_id, agency_id) REFERENCES clients(id, agency_id) ON UPDATE NO ACTION,
  CONSTRAINT fk_tasks_assigned_user FOREIGN KEY (assigned_to, agency_id) REFERENCES users(id, agency_id) ON UPDATE NO ACTION,
  CONSTRAINT fk_tasks_created_user FOREIGN KEY (created_by, agency_id) REFERENCES users(id, agency_id) ON UPDATE NO ACTION,
  CONSTRAINT uq_tasks_id_agency UNIQUE (id, agency_id),
  CONSTRAINT chk_tasks_status CHECK (status IN ('todo', 'in_progress', 'done'))
);

CREATE TABLE IF NOT EXISTS task_dependencies (
  task_id BIGINT NOT NULL,
  depends_on_task_id BIGINT NOT NULL,
  agency_id BIGINT NOT NULL,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  PRIMARY KEY (task_id, depends_on_task_id),
  CONSTRAINT fk_dependency_task FOREIGN KEY (task_id, agency_id) REFERENCES tasks(id, agency_id) ON DELETE CASCADE ON UPDATE NO ACTION,
  CONSTRAINT fk_dependency_parent FOREIGN KEY (depends_on_task_id, agency_id) REFERENCES tasks(id, agency_id) ON DELETE CASCADE ON UPDATE NO ACTION,
  CONSTRAINT chk_no_self_dependency CHECK (task_id <> depends_on_task_id)
);

CREATE INDEX IF NOT EXISTS idx_users_agency ON users (agency_id);
CREATE INDEX IF NOT EXISTS idx_clients_agency_status ON clients (agency_id, status);
CREATE INDEX IF NOT EXISTS idx_tasks_agency_client ON tasks (agency_id, client_id);
CREATE INDEX IF NOT EXISTS idx_tasks_agency_status ON tasks (agency_id, status);
CREATE INDEX IF NOT EXISTS idx_tasks_assigned_to ON tasks (assigned_to);
CREATE INDEX IF NOT EXISTS idx_tasks_due_date ON tasks (agency_id, due_date);
CREATE INDEX IF NOT EXISTS idx_dependencies_parent ON task_dependencies (depends_on_task_id, agency_id);

CREATE INDEX IF NOT EXISTS idx_clients_agency_active_created
  ON clients (agency_id, created_at DESC, id DESC)
  WHERE archived_at IS NULL;

CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX IF NOT EXISTS idx_clients_name_trgm
  ON clients USING GIN (name gin_trgm_ops);
