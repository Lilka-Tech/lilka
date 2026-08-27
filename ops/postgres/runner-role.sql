-- Execute as the database owner after migrations. Runtime login users receive this NOLOGIN role.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'lilka_runner') THEN
    CREATE ROLE lilka_runner NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
END
$$;

REVOKE ALL ON SCHEMA public FROM lilka_runner;
GRANT USAGE ON SCHEMA public TO lilka_runner;

GRANT SELECT ON
  cloud_artifact,
  cloud_deployment,
  cloud_deployment_revision,
  cloud_kill_switch,
  cloud_run,
  cloud_run_outbox,
  cloud_run_attempt,
  cloud_run_event,
  cloud_run_artifact
TO lilka_runner;

GRANT INSERT, UPDATE ON cloud_run_attempt, cloud_run_event, cloud_run_artifact TO lilka_runner;
GRANT UPDATE (status, outcome, "cancelRequestedAt", "terminalAt") ON cloud_run TO lilka_runner;
GRANT UPDATE ("publishedAt", "deadLetteredAt", attempts, "availableAt") ON cloud_run_outbox TO lilka_runner;

-- Example, executed by the operator with a secret supplied out-of-band:
-- CREATE ROLE lilka_runner_runtime LOGIN PASSWORD '<from-vault>';
-- GRANT lilka_runner TO lilka_runner_runtime;
