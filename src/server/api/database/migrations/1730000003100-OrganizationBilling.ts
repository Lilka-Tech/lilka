import type { MigrationInterface, QueryRunner } from 'typeorm';

export class OrganizationBilling1730000003100 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`ALTER TABLE "billing_subscription" ADD COLUMN IF NOT EXISTS "quantity" integer NOT NULL DEFAULT 1`);
    await runner.query(`INSERT INTO "billing_plan" ("code","version","name","capabilities","limits","active")
      VALUES
        ('free',1,'Personal','[]','{"webhookEndpoints":0,"monthlyTriggers":0,"concurrentRuns":0,"monthlyComputeMs":0,"monthlyBudgetCents":0}',true),
        ('team',1,'Organization','["cloud_runs","app:coding-agents","webhooks","project_secrets","cloud_sharing"]','{"webhookEndpoints":20,"monthlyTriggers":20000,"concurrentRuns":5,"monthlyComputeMs":36000000,"monthlyBudgetCents":10000}',true),
        ('enterprise',1,'Enterprise','["cloud_runs","app:coding-agents","webhooks","project_secrets","cloud_sharing","sso","audit","dedicated_runner"]','{"webhookEndpoints":100,"monthlyTriggers":100000,"concurrentRuns":20,"monthlyComputeMs":180000000,"monthlyBudgetCents":50000}',true)
      ON CONFLICT ("code","version") DO UPDATE SET "name"=EXCLUDED."name", "capabilities"=EXCLUDED."capabilities", "limits"=EXCLUDED."limits", "active"=true`);
    await runner.query(`UPDATE "billing_subscription" s SET "planId" = team."id"
      FROM "billing_plan" team, "billing_plan" legacy
      WHERE s."planId" = legacy."id" AND legacy."code" IN ('plus','pro') AND team."code" = 'team' AND team."active" = true`);
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(`ALTER TABLE "billing_subscription" DROP COLUMN IF EXISTS "quantity"`);
  }
}
