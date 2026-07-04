import { ConnectorEntity } from '../entities/connector.entity';
import type { ConnectorAuthMethod, ConnectorStatus } from '../types/connector.types';

export type ConnectorCreateData = {
  providerSlug: string;
  displayName: string;
  authMethod: ConnectorAuthMethod;
  status?: ConnectorStatus;
  oauthConnectionId?: string;
  providerConfig?: Record<string, unknown>;
  encryptedSessionData?: string;
  accountLabel?: string;
};

export abstract class ConnectorsRepository {
  abstract findAll(): Promise<ConnectorEntity[]>;
  abstract findById(id: string): Promise<ConnectorEntity | null>;
  abstract findByProvider(providerSlug: string): Promise<ConnectorEntity[]>;
  abstract create(data: ConnectorCreateData): Promise<ConnectorEntity>;
  abstract update(id: string, data: Partial<ConnectorCreateData>): Promise<void>;
  abstract updateStatus(id: string, status: ConnectorStatus): Promise<void>;
  abstract delete(id: string): Promise<void>;
}
