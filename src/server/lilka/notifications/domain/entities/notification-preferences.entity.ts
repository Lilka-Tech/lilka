import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity()
export class NotificationPreferencesEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ default: true })
  taskCompleted!: boolean;

  @Column({ default: true })
  taskFailed!: boolean;

  @Column({ default: true })
  boardTaskAwaiting!: boolean;

  @Column({ default: true })
  improvementProposal!: boolean;

  @Column({ default: true })
  triggerFailed!: boolean;
}
