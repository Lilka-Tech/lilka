import { Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn, type Relation } from 'typeorm';
import type { TaskEntity } from '@/server/lilka/tasks/domain/entities/task.entity';
import type { MessageContentPart, MessageProviderOptions } from '../types/message-content.type';

@Entity()
export class MessageEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  role!: 'user' | 'assistant' | 'system' | 'tool';

  @Column({ type: 'simple-json' })
  content!: string | MessageContentPart[];

  @Column({ type: 'simple-json', nullable: true })
  providerOptions?: MessageProviderOptions | undefined;

  @ManyToOne('TaskEntity', (task: TaskEntity) => task.messages)
  @JoinColumn({ name: 'taskId' })
  task!: Relation<TaskEntity>;

  @CreateDateColumn()
  createdAt!: Date;
}
