import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity('handoff_session_entity')
export class HandoffSessionEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 240, default: 'Handoff Session' })
  title!: string;

  @Column({ type: 'varchar', length: 64, default: 'unconfigured' })
  topologyId!: string;

  @Column({ type: 'text', default: '[]' })
  activePiecesJson!: string;

  @Column({ type: 'varchar', length: 24, default: 'text' })
  outputMode!: string;

  @Column({ type: 'varchar', length: 32, default: 'idle' })
  status!: string;

  @Column({ type: 'int', default: 0 })
  turnCount!: number;

  @Column({ type: 'int', default: 0 })
  actionCount!: number;

  @Column({ type: 'text', default: '' })
  transcriptSummary!: string;

  @Column({ type: 'text', default: '[]' })
  timelineJson!: string;

  @CreateDateColumn()
  startedAt!: Date;

  @Column({ type: 'datetime', nullable: true })
  endedAt?: Date | null;
}
