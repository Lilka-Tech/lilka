import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

export type FileManifestEntry = {
  hash: string;
  size: number;
  content?: string;
};

export type FileManifest = Record<string, FileManifestEntry>;

@Entity()
@Index(['scopeId'], { unique: true })
export class ChangeBaselineManifestEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('text')
  scopeId!: string;

  @Column('text')
  projectRoot!: string;

  @Column('simple-json')
  manifest!: FileManifest;

  @CreateDateColumn()
  createdAt!: Date;
}
