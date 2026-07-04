import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import type { ConnectorAuthMethod, ConnectorStatus } from '../types/connector.types';

@Entity()
export class ConnectorEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar' })
  providerSlug!: string;

  @Column({ type: 'varchar' })
  displayName!: string;

  @Column({ type: 'varchar' })
  authMethod!: ConnectorAuthMethod;

  @Column({ type: 'varchar', default: 'disconnected' })
  status!: ConnectorStatus;

  @Column({ type: 'varchar', nullable: true })
  oauthConnectionId?: string;

  @Column({ type: 'simple-json', nullable: true })
  providerConfig?: Record<string, unknown>;

  @Column({ type: 'text', nullable: true })
  encryptedSessionData?: string;

  @Column({ type: 'varchar', nullable: true })
  accountLabel?: string;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
