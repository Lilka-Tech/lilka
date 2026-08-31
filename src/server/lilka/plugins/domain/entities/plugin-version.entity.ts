import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import type { NativePluginFormat, PluginDiagnostic } from '../plugin.types';

@Entity('native_plugin_version')
@Index(['pluginId', 'digest'], { unique: true })
export class PluginVersionEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') pluginId!: string;
  @Column() version!: string;
  @Column({ type: 'text' }) format!: NativePluginFormat;
  @Column({ length: 64 }) digest!: string;
  @Column() storagePath!: string;
  @Column() manifestPath!: string;
  @Column({ nullable: true }) license!: string | null;
  @Column({ type: 'simple-json', default: '[]' }) diagnostics!: PluginDiagnostic[];
  @Column({ default: 'local-import' }) provenance!: string;
  @CreateDateColumn() createdAt!: Date;
}
