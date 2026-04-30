import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import type { AppearanceIconThemeArtifact } from '@/server/shared/schemas/appearance-schemas';

@Entity()
export class AppearanceIconThemeEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  name!: string;

  @Column({ type: 'text' })
  description!: string;

  @Column()
  semver!: string;

  @Column({ type: 'simple-json' })
  fileIcons!: AppearanceIconThemeArtifact['fileIcons'];

  @Column({ type: 'simple-json' })
  folderIcons!: AppearanceIconThemeArtifact['folderIcons'];

  @Column({ type: 'simple-json', nullable: true })
  definition!: AppearanceIconThemeArtifact['definition'] | null;

  @Column({ type: 'simple-json' })
  fallback!: AppearanceIconThemeArtifact['fallback'];

  @Column({ nullable: true })
  sourceListingId!: string | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
