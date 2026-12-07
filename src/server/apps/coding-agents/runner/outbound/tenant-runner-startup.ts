import type { DataSource } from 'typeorm';
import { runnerTrustScope } from '../domain/runner-trust-policy';

export class TenantRunnerStartup {
  static async verify(database: DataSource): Promise<void> {
    const tenantId = process.env.RUNNER_TENANT_ID;
    if (tenantId === undefined) return;

    const trust = runnerTrustScope();
    if (
      !tenantId ||
      trust.tenantIds.length !== 1 ||
      trust.tenantIds[0] !== tenantId ||
      !trust.artifactDigests.length ||
      process.env.CLOUD_MULTI_TENANT_EXECUTION_ENABLED === 'true' ||
      !process.env.RUNNER_DATABASE_URL?.trim() ||
      !process.env.REDIS_URL?.trim() ||
      !process.env.CLOUD_VAULT_PATH?.trim() ||
      !process.env.CLOUD_VAULT_MASTER_KEY?.trim() ||
      !process.env.CLOUD_ARTIFACT_PATH?.trim()
    ) {
      throw new Error('Dedicated Runner requires exactly one trusted tenant and explicit scoped resources');
    }

    const [identity] = await database.query(
      `SELECT lilka_runner_security.tenant_id()::text AS tenant,
              pg_has_role(session_user, 'lilka_runner', 'MEMBER') AS member,
              NOT (r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication) AS restricted
         FROM pg_catalog.pg_roles r WHERE r.rolname = session_user`,
    );
    if (identity?.tenant !== tenantId || !identity.member || !identity.restricted) {
      throw new Error('Runner database login is not restricted to the configured tenant');
    }
  }
}
