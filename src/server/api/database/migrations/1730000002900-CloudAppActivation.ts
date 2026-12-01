import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CloudAppActivation1730000002900 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`
      ALTER TABLE cloud_app
        ADD COLUMN "activeRevisionId" uuid,
        ADD COLUMN "approvalPolicyVersion" integer NOT NULL DEFAULT 0,
        ADD COLUMN "approverIds" uuid[] NOT NULL DEFAULT '{}',
        ADD FOREIGN KEY ("tenantId",id,"activeRevisionId") REFERENCES cloud_app_revision ("tenantId","appId",id);
      CREATE TABLE cloud_app_revision_approval (
        "tenantId" uuid NOT NULL,
        "appId" uuid NOT NULL,
        "revisionId" uuid NOT NULL,
        "policyVersion" integer NOT NULL,
        "approvedBy" uuid NOT NULL REFERENCES marketplace_user_entity(id) ON DELETE RESTRICT,
        "approvedAt" timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY ("tenantId","appId","revisionId","policyVersion","approvedBy"),
        FOREIGN KEY ("tenantId","appId","revisionId") REFERENCES cloud_app_revision ("tenantId","appId",id)
      );
      CREATE TABLE cloud_app_run (
        "runId" uuid PRIMARY KEY REFERENCES cloud_run(id) ON DELETE CASCADE,
        "tenantId" uuid NOT NULL,
        "appId" uuid NOT NULL,
        "revisionId" uuid NOT NULL,
        "agencyName" varchar(64) NOT NULL,
        "createdBy" uuid NOT NULL REFERENCES marketplace_user_entity(id) ON DELETE RESTRICT,
        FOREIGN KEY ("tenantId","appId","revisionId") REFERENCES cloud_app_revision ("tenantId","appId",id)
      );
      CREATE INDEX ON cloud_app_run ("tenantId","appId","runId");
    `);
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(`
      DROP TABLE cloud_app_run;
      DROP TABLE cloud_app_revision_approval;
      ALTER TABLE cloud_app DROP COLUMN "activeRevisionId", DROP COLUMN "approvalPolicyVersion", DROP COLUMN "approverIds";
    `);
  }
}
