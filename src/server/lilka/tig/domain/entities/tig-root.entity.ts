import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { TigRootStatus } from '../enums/tig.enum';

@Entity()
@Index(['projectId', 'name'], { unique: true })
@Index(['projectId', 'status'])
export class TigRootEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('text')
  projectId!: string;

  @Column('text')
  name!: string;

  @Column('text', { default: TigRootStatus.ACTIVE })
  status!: TigRootStatus;

  @Column('text', { nullable: true })
  integrationError?: string | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
