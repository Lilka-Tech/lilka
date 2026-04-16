import { Column, Entity, JoinColumn, ManyToOne, OneToMany, PrimaryGeneratedColumn } from 'typeorm';
import { AgentToolPermissionEntity } from '@/server/lilka/agents/domain/entities/agent-tool-permission.entity';
import { ToolGroupEntity } from './tool-group.entity';

@Entity('tools')
export class ToolEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ unique: true })
  name!: string;

  @Column()
  description!: string;

  @Column()
  source!: string;

  @Column({ type: 'simple-json' })
  parametersSchema!: Record<string, unknown>;

  @Column({ nullable: true })
  groupId!: string | null;

  @ManyToOne(
    () => ToolGroupEntity,
    (group) => group.tools,
    { nullable: true },
  )
  @JoinColumn({ name: 'groupId' })
  group!: ToolGroupEntity | null;

  @OneToMany(
    () => AgentToolPermissionEntity,
    (permission) => permission.tool,
  )
  toolPermissions!: AgentToolPermissionEntity[];
}
