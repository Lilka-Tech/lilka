import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

/**
 * Content-addressed storage for context snapshots that do not fit in the
 * bounded inline diagnostic envelope. The body contains the complete
 * redacted JSON document, so a snapshot remains reconstructable after a
 * process restart.
 */
@Entity()
export class ContextSnapshotBodyEntity {
  @PrimaryColumn()
  digest!: string;

  @Column('integer')
  byteLength!: number;

  @Column({ type: 'text' })
  content!: string;

  @CreateDateColumn()
  createdAt!: Date;
}
