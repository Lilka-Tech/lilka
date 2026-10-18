import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Additive schema for the managed-secret APIs already registered by ProjectsModule. */
export class ManagedProjectSecrets1730000002700 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`CREATE TABLE IF NOT EXISTS api_project_secret_metadata (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), scope varchar NOT NULL DEFAULT 'project',
      "ownerId" varchar NOT NULL DEFAULT '', "projectId" varchar NOT NULL DEFAULT '', name varchar NOT NULL,
      "vaultRef" varchar NOT NULL, version integer NOT NULL DEFAULT 1, status varchar NOT NULL DEFAULT 'active',
      "createdAt" timestamp NOT NULL DEFAULT now(), "updatedAt" timestamp NOT NULL DEFAULT now())`);
    await runner.query(`CREATE INDEX IF NOT EXISTS "IDX_managed_secret_project" ON api_project_secret_metadata ("projectId")`);
    await runner.query(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_managed_secret_owner_name" ON api_project_secret_metadata (scope,"ownerId","projectId",name)`);
    await runner.query(`CREATE TABLE IF NOT EXISTS api_project_secret_audit_event (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), "projectId" varchar NOT NULL, "actorUserId" varchar NOT NULL,
      action varchar NOT NULL, "secretId" varchar NOT NULL, details text, "createdAt" timestamp NOT NULL DEFAULT now())`);
    await runner.query(`CREATE INDEX IF NOT EXISTS "IDX_managed_secret_audit_project" ON api_project_secret_audit_event ("projectId")`);
    await runner.query(`CREATE TABLE IF NOT EXISTS api_secret_share (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), "secretId" varchar NOT NULL, "tenantId" varchar NOT NULL,
      "grantorUserId" varchar NOT NULL, "granteeUserId" varchar NOT NULL, "createdAt" timestamp NOT NULL DEFAULT now())`);
    await runner.query(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_managed_secret_share_grantee" ON api_secret_share ("secretId","granteeUserId")`);
    for (const column of ['secretId', 'tenantId', 'granteeUserId'])
      await runner.query(`CREATE INDEX IF NOT EXISTS "IDX_managed_share_${column}" ON api_secret_share ("${column}")`);
  }
  async down(): Promise<void> {
    // Deliberately retain encrypted-reference metadata and audit/share records.
    // Rolling back application code must not destroy customer credentials.
  }
}
