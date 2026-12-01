import type { MigrationInterface, QueryRunner } from 'typeorm';
export class CloudSecretVaultJournal1730000002600 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(
      `CREATE TABLE cloud_secret_vault_journal (id uuid PRIMARY KEY, "tenantId" uuid NOT NULL, "secretId" uuid NOT NULL, "storageId" varchar NULL, "vaultRef" varchar NOT NULL UNIQUE, state varchar NOT NULL CHECK (state IN ('reserved','promoted','retired')), "cleanupAttempts" integer NOT NULL DEFAULT 0, "checkedAt" timestamptz NULL, "errorCode" varchar NULL, "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now())`,
    );
    await runner.query(`CREATE INDEX "IDX_cloud_secret_vault_journal_pending" ON cloud_secret_vault_journal ("checkedAt" ASC NULLS FIRST,"createdAt" ASC)`);
  }
  async down(_runner: QueryRunner): Promise<void> {
    // Recovery provenance and retirement tombstones outlive code rollback.
    // Dropping them would strand encrypted candidates without an ownership record.
  }
}
