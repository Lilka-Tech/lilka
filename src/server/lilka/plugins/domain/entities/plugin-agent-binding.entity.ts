import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity('native_plugin_agent_binding')
@Index(['agentId', 'componentId'], { unique: true })
export class PluginAgentBindingEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') pluginId!: string;
  @Column('uuid') componentId!: string;
  @Column('uuid') agentId!: string;
  @Column({ type: 'uuid', nullable: true }) permissionId!: string | null;
  @Column({ default: true }) active!: boolean;
  @Column({ type: 'text', nullable: true }) degradedReason!: string | null;
}
