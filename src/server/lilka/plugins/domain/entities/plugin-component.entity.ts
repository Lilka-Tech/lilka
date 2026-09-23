import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import type { PluginComponentKind } from '../plugin.types';

@Entity('native_plugin_component')
@Index(['versionId', 'componentRef'], { unique: true })
export class PluginComponentEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') pluginId!: string;
  @Column('uuid') versionId!: string;
  @Column() componentRef!: string;
  @Column() namespace!: string;
  @Column({ type: 'text' }) kind!: PluginComponentKind;
  @Column() name!: string;
  @Column({ type: 'text', default: '' }) description!: string;
  @Column({ nullable: true }) sourcePath!: string | null;
  @Column() compatibility!: 'supported' | 'unsupported' | 'invalid';
  @Column({ type: 'simple-json', default: '{}' }) config!: Record<string, unknown>;
  @Column({ type: 'simple-json', default: '[]' }) requiredSecrets!: string[];
  @Column({ type: 'uuid', nullable: true }) projectionId!: string | null;
  @Column({ nullable: true }) projectionType!: 'skill' | 'mcp' | 'agent' | 'command' | 'trigger' | 'hook' | null;
}
