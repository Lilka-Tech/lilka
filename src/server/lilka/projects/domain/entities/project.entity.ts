import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { ProjectVisibility } from '@/server/shared/enums/project/project-visibility.enum';

@Entity()
export class ProjectEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ length: 100 })
  name!: string;

  @Column({ nullable: true })
  emoji?: string | null;

  @Column({ type: 'text', nullable: true })
  description?: string | null;

  @Column({ nullable: true })
  linkedAgencyId?: string | null;

  @Column({ nullable: true })
  linkedAgentId?: string | null;

  @Column({ type: 'simple-json', nullable: true })
  linkedAgentIds?: string[] | null;

  @Column({ type: 'simple-json', nullable: true })
  linkedAgencyIds?: string[] | null;

  // --- Novos campos (projeto privado) ---

  @Column({ type: 'varchar', default: ProjectVisibility.PRIVATE })
  visibility!: ProjectVisibility;

  @Column({ nullable: true })
  ownerId?: string | null;

  @Column({ nullable: true, unique: true })
  inviteCode?: string | null;

  @Column({ nullable: true })
  remoteId?: string | null;

  @Column({ default: 0 })
  remoteVersion!: number;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
