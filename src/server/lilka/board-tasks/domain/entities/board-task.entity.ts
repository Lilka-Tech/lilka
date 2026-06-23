import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

import { BoardTaskStatus } from '@/server/shared/enums/board/board-task-status.enum';

@Entity('board_tasks')
export class BoardTaskEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  projectId!: string;

  @Column()
  title!: string;

  @Column({ type: 'text', nullable: true })
  description!: string | null;

  @Column({ type: 'varchar', default: BoardTaskStatus.PENDING })
  status!: BoardTaskStatus;

  @Column({ nullable: true })
  suggestedAgencyId!: string | null;

  @Column({ nullable: true })
  executionTaskId!: string | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
