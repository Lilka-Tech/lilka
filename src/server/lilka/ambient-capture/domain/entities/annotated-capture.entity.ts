import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity()
export class AnnotatedCaptureEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar' })
  title!: string;

  @Column({ type: 'varchar' })
  bundlePath!: string;

  @Column({ type: 'varchar', nullable: true })
  appName?: string | null;

  @Column({ type: 'int', default: 0 })
  durationMs!: number;

  @Column({ type: 'text', default: '' })
  transcriptText!: string;

  @Column({ type: 'text', default: '' })
  summaryMarkdown!: string;

  @Column({ type: 'text', nullable: true })
  imageAnalysis?: string | null;

  @Column({ type: 'text', nullable: true })
  videoAnalysis?: string | null;

  @Column({ type: 'int', default: 0 })
  keyframeCount!: number;

  @Column({ type: 'int', default: 0 })
  markCount!: number;

  @Column({ type: 'text', default: '' })
  clipboardPrompt!: string;

  @Column({ type: 'boolean', default: true })
  hasVideo!: boolean;

  @Column({ type: 'boolean', default: true })
  hasAudio!: boolean;

  @CreateDateColumn()
  createdAt!: Date;
}
