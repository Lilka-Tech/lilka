import { Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn, type Relation } from 'typeorm';
import type { MessageContentPart, MessageProviderOptions } from '../types/message-content.type';

/**
 * Minimal structural reference to a Task required by this module. Avoids a
 * cross-module domain import of TaskEntity — TypeORM resolves the relation
 * by entity-name string at runtime.
 */
interface TaskRef {
  id: string;
}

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

  @ManyToOne('TaskEntity')
  @JoinColumn({ name: 'taskId' })
  task!: Relation<TaskRef>;

  @CreateDateColumn()
  createdAt!: Date;
}
