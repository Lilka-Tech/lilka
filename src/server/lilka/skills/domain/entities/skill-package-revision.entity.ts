import { Column, Entity, PrimaryColumn } from 'typeorm';

/**
 * SQLite-owned revision token for one Skill package. The table is also created
 * defensively by `ensureSkillPackageRevisions` for raw/legacy writers; the entity
 * gives brand-new databases the schema without a migration seed.
 */
@Entity('skill_package_revision')
export class SkillPackageRevisionEntity {
  @PrimaryColumn()
  skillId!: string;

  @Column()
  token!: string;
}
