import { Column, Entity, Index, PrimaryColumn } from 'typeorm';
import type { VerifiedGoogleIdentity } from '../services/google-id-token-verifier.service';
@Entity('api_desktop_sign_in')
export class DesktopSignInEntity {
  @PrimaryColumn({ type: 'varchar', length: 43 }) id!: string;
  @Column({ type: 'varchar', length: 43 }) codeChallenge!: string;
  @Column({ type: 'varchar', length: 16 }) state!: 'pending' | 'completed' | 'consumed';
  @Index() @Column() expiresAt!: Date;
  /** Verified claims only: never Google credentials, API JWT or refresh tokens. */
  @Column({ type: 'simple-json', nullable: true })
  identity!: VerifiedGoogleIdentity | null;
  @Column({ nullable: true }) consumedAt!: Date | null;
}
