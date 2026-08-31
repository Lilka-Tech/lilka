import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

@Entity('native_plugin_secret')
@Index(['pluginId', 'name'], { unique: true })
export class PluginSecretEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column('uuid') pluginId!: string;
  @Column() name!: string;
  /** Local-only value. Never expose this entity directly from a router or formatter. */
  @Column({ type: 'text' }) value!: string;
  @CreateDateColumn() createdAt!: Date;
  @UpdateDateColumn() updatedAt!: Date;
}
