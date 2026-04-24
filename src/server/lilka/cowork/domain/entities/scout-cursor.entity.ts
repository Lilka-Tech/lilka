import { Column, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

/**
 * Per-path cursor used by Scout to flag "arquivos novos" (Tier-0 2026-04-21).
 * A file is considered new if `mtime > lastSeenAt`. The cursor is bumped
 * explicitly via `markPathSeen`, not on every listFolderEnriched call —
 * consumer controls when a folder is "read" (typically after the user
 * actively clicks/opens it, not on background hover).
 */
@Entity()
@Index(['userProfileId', 'path'], { unique: true })
export class ScoutCursorEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  path!: string;

  @Column({ nullable: true })
  userProfileId?: string | null;

  @Column({ type: 'datetime' })
  lastSeenAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
