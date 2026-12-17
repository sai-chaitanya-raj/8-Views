ALTER TABLE users DROP CONSTRAINT IF EXISTS chk_users_role;

UPDATE users SET role = 'ADMIN' WHERE LOWER(role) = 'admin';
UPDATE users SET role = 'EMPLOYEE' WHERE LOWER(role) = 'member' OR role NOT IN ('ADMIN', 'MANAGER', 'EMPLOYEE', 'VIEWER');

ALTER TABLE users ALTER COLUMN role SET DEFAULT 'EMPLOYEE';
ALTER TABLE users ADD CONSTRAINT chk_users_role CHECK (role IN ('ADMIN', 'MANAGER', 'EMPLOYEE', 'VIEWER'));

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ(6),
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW();

CREATE TABLE IF NOT EXISTS agency_memberships (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id BIGINT NOT NULL,
  agency_id BIGINT NOT NULL,
  role VARCHAR(20) NOT NULL DEFAULT 'EMPLOYEE',
  status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_memberships_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE ON UPDATE NO ACTION,
  CONSTRAINT fk_memberships_agency FOREIGN KEY (agency_id) REFERENCES agencies(id) ON DELETE CASCADE ON UPDATE NO ACTION,
  CONSTRAINT uq_membership_user_agency UNIQUE (user_id, agency_id),
  CONSTRAINT chk_membership_role CHECK (role IN ('ADMIN', 'MANAGER', 'EMPLOYEE', 'VIEWER')),
  CONSTRAINT chk_membership_status CHECK (status IN ('ACTIVE', 'SUSPENDED'))
);

CREATE INDEX IF NOT EXISTS idx_memberships_agency_status ON agency_memberships (agency_id, status);
CREATE INDEX IF NOT EXISTS idx_memberships_user ON agency_memberships (user_id);

INSERT INTO agency_memberships (user_id, agency_id, role, status)
SELECT id, agency_id, role, 'ACTIVE'
FROM users
ON CONFLICT (user_id, agency_id) DO NOTHING;

CREATE TABLE IF NOT EXISTS sessions (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  family_id VARCHAR(64) NOT NULL,
  user_id BIGINT NOT NULL,
  agency_id BIGINT NOT NULL,
  token_hash VARCHAR(128) NOT NULL,
  replaced_by_id BIGINT,
  user_agent VARCHAR(500),
  ip_address VARCHAR(64),
  expires_at TIMESTAMPTZ(6) NOT NULL,
  used_at TIMESTAMPTZ(6),
  revoked_at TIMESTAMPTZ(6),
  revoke_reason VARCHAR(100),
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_sessions_user_agency FOREIGN KEY (user_id, agency_id) REFERENCES users(id, agency_id) ON DELETE CASCADE ON UPDATE NO ACTION,
  CONSTRAINT uq_sessions_token_hash UNIQUE (token_hash)
);

CREATE INDEX IF NOT EXISTS idx_sessions_user_agency ON sessions (user_id, agency_id);
CREATE INDEX IF NOT EXISTS idx_sessions_family ON sessions (family_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions (expires_at);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id BIGINT NOT NULL,
  agency_id BIGINT NOT NULL,
  token_hash VARCHAR(128) NOT NULL,
  expires_at TIMESTAMPTZ(6) NOT NULL,
  used_at TIMESTAMPTZ(6),
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_password_reset_user_agency FOREIGN KEY (user_id, agency_id) REFERENCES users(id, agency_id) ON DELETE CASCADE ON UPDATE NO ACTION,
  CONSTRAINT uq_password_reset_token_hash UNIQUE (token_hash)
);

CREATE INDEX IF NOT EXISTS idx_password_reset_user_expires ON password_reset_tokens (user_id, expires_at);

CREATE TABLE IF NOT EXISTS email_verification_tokens (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id BIGINT NOT NULL,
  agency_id BIGINT NOT NULL,
  token_hash VARCHAR(128) NOT NULL,
  expires_at TIMESTAMPTZ(6) NOT NULL,
  used_at TIMESTAMPTZ(6),
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_email_verify_user_agency FOREIGN KEY (user_id, agency_id) REFERENCES users(id, agency_id) ON DELETE CASCADE ON UPDATE NO ACTION,
  CONSTRAINT uq_email_verify_token_hash UNIQUE (token_hash)
);

CREATE INDEX IF NOT EXISTS idx_email_verify_user_expires ON email_verification_tokens (user_id, expires_at);

CREATE TABLE IF NOT EXISTS security_events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  agency_id BIGINT,
  user_id BIGINT,
  event_type VARCHAR(64) NOT NULL,
  ip_address VARCHAR(64),
  metadata JSONB,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_security_events_agency_created ON security_events (agency_id, created_at);
CREATE INDEX IF NOT EXISTS idx_security_events_type_created ON security_events (event_type, created_at);
