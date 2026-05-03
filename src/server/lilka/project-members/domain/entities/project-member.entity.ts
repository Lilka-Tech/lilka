import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';
import type { MemberRole } from '../../../project-authorization/domain/types/member-role.type';

@Entity()
export class ProjectMemberEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  projectId!: string;

  @Column()
  userId!: string;

  @Column({ type: 'varchar', default: 'editor' })
  role!: MemberRole;

  @CreateDateColumn()
  joinedAt!: Date;
}
