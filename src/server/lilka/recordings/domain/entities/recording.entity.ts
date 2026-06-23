import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity()
export class RecordingEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  projectId!: string;

  @Column()
  name!: string;

  @Column()
  filename!: string;

  @Column()
  durationMs!: number;

  @Column()
  fileSize!: number;

  @Column({ type: 'simple-json', nullable: true })
  sources?: { type: string; label: string }[] | null;

  @CreateDateColumn()
  createdAt!: Date;
}
