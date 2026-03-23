import { Column, Entity, OneToMany, PrimaryGeneratedColumn } from 'typeorm';
import { AgentToolPermissionEntity } from '@/server/modules/agents/domain/entities/agent-tool-permission.entity';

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
  parametersSchema!: Record<string, any>;

  @OneToMany(
    () => AgentToolPermissionEntity,
    (permission) => permission.tool,
  )
  toolPermissions!: AgentToolPermissionEntity[];
}
