import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CloudProjectSharing1730000002400 implements MigrationInterface {
  name = 'CloudProjectSharing1730000002400';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "cloud_project_file" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "tenantId" varchar NOT NULL, "projectId" varchar NOT NULL, "path" varchar NOT NULL, "objectKey" varchar NOT NULL, "checksum" varchar NOT NULL, "size" bigint NOT NULL, "version" integer NOT NULL DEFAULT 1, "state" varchar NOT NULL DEFAULT 'active', "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(), "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now(), CONSTRAINT "PK_cloud_project_file" PRIMARY KEY ("id"), CONSTRAINT "UQ_cloud_project_file_path" UNIQUE ("projectId", "path"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "cloud_project_sharing_state" ("projectId" varchar NOT NULL, "tenantId" varchar NOT NULL, "status" varchar NOT NULL DEFAULT 'active', "readOnlySince" TIMESTAMPTZ, "retentionEndsAt" TIMESTAMPTZ, "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now(), CONSTRAINT "PK_cloud_project_sharing_state" PRIMARY KEY ("projectId"))`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "cloud_project_sharing_state"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "cloud_project_file"`);
  }
}
