import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

/**
 * Maps an installation-local author id to a signed-in account for display only.
 *
 * When a user who authored messages offline signs in, we record this link so
 * their local author id resolves to the account's canonical name — without ever
 * rewriting the immutable, embedded authorship stored on each message/task.
 */
@Entity('identity_link_entity')
export class IdentityLinkEntity {
  /** The installation-local author id (UserSettingsEntity.id) used before sign-in. */
  @PrimaryColumn({ type: 'varchar' })
  localUuid!: string;

  /** The signed-in account id this local identity was reconciled to. */
  @Column({ type: 'varchar' })
  accountId!: string;

  /** Cached account display name for offline-friendly resolution. No avatar/photo. */
  @Column({ type: 'varchar', nullable: true })
  accountName?: string | null;

  @CreateDateColumn()
  linkedAt!: Date;
}
