import type { MigrationInterface, QueryRunner } from 'typeorm';

export class BillingUsageMeterExport1730000001500 implements MigrationInterface {
  name = 'BillingUsageMeterExport1730000001500';

  async up(q: QueryRunner): Promise<void> {
    await q.query(
      `CREATE TABLE "billing_usage_meter_export" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "usageEventId" uuid NOT NULL UNIQUE REFERENCES "billing_usage_event"("id") ON DELETE CASCADE,
        "providerEventId" varchar NOT NULL,
        "status" varchar NOT NULL DEFAULT 'exported',
        "error" text,
        "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_billing_usage_meter_export" PRIMARY KEY ("id")
      )`,
    );
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "billing_usage_meter_export"`);
  }
}
