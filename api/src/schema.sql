CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  username      VARCHAR(32) UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role          VARCHAR(16) NOT NULL DEFAULT 'student',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Added for the e-mail features (welcome mail, password reset by OTP).
ALTER TABLE users ADD COLUMN IF NOT EXISTS email VARCHAR(254);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_key ON users (lower(email));

CREATE TABLE IF NOT EXISTS problems (
  id                 SERIAL PRIMARY KEY,
  slug               VARCHAR(64) UNIQUE NOT NULL,
  title              TEXT NOT NULL,
  difficulty         VARCHAR(16) NOT NULL,
  statement          TEXT NOT NULL,
  time_limit_ms      INT NOT NULL DEFAULT 2000,
  memory_limit_mb    INT NOT NULL DEFAULT 256,
  reference_solution JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS testcases (
  id              SERIAL PRIMARY KEY,
  problem_id      INT NOT NULL REFERENCES problems(id) ON DELETE CASCADE,
  ord             INT NOT NULL,
  input           TEXT NOT NULL,
  expected_output TEXT NOT NULL,
  is_sample       BOOLEAN NOT NULL DEFAULT false,
  UNIQUE (problem_id, ord)
);

CREATE TABLE IF NOT EXISTS submissions (
  id             SERIAL PRIMARY KEY,
  user_id        INT NOT NULL REFERENCES users(id),
  problem_id     INT NOT NULL REFERENCES problems(id),
  language       VARCHAR(16) NOT NULL,
  code           TEXT NOT NULL,
  status         VARCHAR(8) NOT NULL DEFAULT 'QUEUED',
  score          INT,
  passed         INT,
  total          INT,
  time_ms        INT,
  results        JSONB,
  compile_output TEXT,
  served_by      TEXT,
  judged_by      TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  judged_at      TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_submissions_user    ON submissions (user_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_submissions_problem ON submissions (problem_id);
CREATE INDEX IF NOT EXISTS idx_submissions_created ON submissions (created_at DESC);

CREATE TABLE IF NOT EXISTS solved (
  user_id    INT NOT NULL REFERENCES users(id),
  problem_id INT NOT NULL REFERENCES problems(id),
  solved_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, problem_id)
);
