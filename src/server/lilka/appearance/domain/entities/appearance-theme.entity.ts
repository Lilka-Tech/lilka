import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import type { AppearanceThemeArtifact } from '@/server/shared/schemas/appearance-schemas';

@Entity()
export class AppearanceThemeEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  name!: string;

  @Column({ type: 'text' })
  description!: string;

  @Column()
  semver!: string;

  @Column()
  modeHint!: 'light' | 'dark';

  @Column({ type: 'simple-json' })
  tokens!: AppearanceThemeArtifact['tokens'];

  @Column({ type: 'simple-json', nullable: true })
  preview!: AppearanceThemeArtifact['preview'] | null;

  @Column({ nullable: true })
  sourceListingId!: string | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
