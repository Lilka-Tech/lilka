import type { SharedV3ProviderOptions } from '@ai-sdk/provider';
import type { ContentPart } from 'ai';
import { ToolSet } from 'ai';
import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  type Relation,
} from 'typeorm';
import type { TaskEntity } from '@/server/modules/lilka/tasks/domain/entities/task.entity';

@Entity()
export class MessageEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  role!: 'user' | 'assistant' | 'system' | 'tool';

  @Column({ type: 'simple-json' })
  content!: string | ContentPart<ToolSet>[];

  @Column({ type: 'simple-json', nullable: true })
  providerOptions?: SharedV3ProviderOptions | undefined;

  @ManyToOne('TaskEntity', (task: TaskEntity) => task.messages)
  @JoinColumn({ name: 'taskId' })
  task!: Relation<TaskEntity>;

  @CreateDateColumn()
  createdAt!: Date;
}
