import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity()
export class AttachmentEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  name!: string;

  @Column()
  mimeType!: string;

  @Column('integer')
  size!: number;

  /** Absolute path on disk where the upload is stored. */
  @Column()
  filePath!: string;

  @CreateDateColumn()
  createdAt!: Date;
}
