import type { MigrationInterface, QueryRunner } from 'typeorm';

export class PapersSchema1730000003200 implements MigrationInterface {
  name = 'PapersSchema1730000003200';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "api_paper" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "slug" character varying(140) NOT NULL,
        "title" character varying(200) NOT NULL,
        "subtitle" text NOT NULL,
        "summary" text NOT NULL,
        "category" character varying(64) NOT NULL,
        "badge" character varying(80),
        "tags" text NOT NULL,
        "authors" text NOT NULL,
        "status" character varying(24) NOT NULL DEFAULT 'published',
        "bodyMarkdown" text NOT NULL,
        "benchmarks" text,
        "readingTimeMinutes" integer NOT NULL DEFAULT 1,
        "featured" boolean NOT NULL DEFAULT false,
        "publishedAt" TIMESTAMPTZ,
        "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_api_paper" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_api_paper_slug" UNIQUE ("slug")
      )
    `);
    await queryRunner.query(`CREATE INDEX "IDX_api_paper_status_publishedAt" ON "api_paper" ("status", "publishedAt")`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_api_paper_status_publishedAt"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "api_paper"`);
  }
}
