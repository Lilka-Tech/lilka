import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity()
@Index(['tokenHash', 'requesterIp', 'createdAt'])
export class ConversationShareForkAttemptEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  tokenHash!: string;

  @Column()
  requesterIp!: string;

  @CreateDateColumn()
  createdAt!: Date;
}
