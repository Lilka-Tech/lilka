import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity()
@Index('UQ_hook_migration_diagnostic_source', ['sourceKind', 'sourceId'], { unique: true })
export class HookMigrationDiagnosticEntity {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ type: 'varchar' }) sourceKind!: string;
  @Column({ type: 'varchar' }) sourceId!: string;
  @Column({ type: 'varchar' }) code!: string;
  @Column({ type: 'varchar', nullable: true }) ownerId!: string | null;
}
