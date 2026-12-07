import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity('cloud_harness_checkpoint')
@Index(['sessionId', 'createdAt'])
export class CloudHarnessCheckpointEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  sessionId!: string;

  @Column()
  stepId!: string;

  @Column({ type: 'simple-json' })
  payload!: Record<string, unknown>;

  @CreateDateColumn()
  createdAt!: Date;
}
