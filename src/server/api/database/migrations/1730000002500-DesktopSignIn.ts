import type { MigrationInterface, QueryRunner } from 'typeorm';
export class DesktopSignIn1730000002500 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "api_desktop_sign_in" ("id" varchar(43) PRIMARY KEY, "codeChallenge" varchar(43) NOT NULL, "state" varchar(16) NOT NULL, "expiresAt" TIMESTAMPTZ NOT NULL, "identity" text, "consumedAt" TIMESTAMPTZ)`,
    );
    await queryRunner.query(`CREATE INDEX "IDX_desktop_sign_in_expiry" ON "api_desktop_sign_in" ("expiresAt")`);
  }
  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE "api_desktop_sign_in"');
  }
}
