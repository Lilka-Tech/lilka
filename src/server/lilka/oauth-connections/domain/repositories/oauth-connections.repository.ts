import { OAuthConnectionEntity, type OAuthConnectionStatus, type OAuthCredentialSource } from '../entities/oauth-connection.entity';

export type OAuthConnectionCreateData = {
  providerName: string;
  accessToken?: string;
  refreshToken?: string;
  credentialSource?: OAuthCredentialSource;
  idToken?: string;
  accountId?: string;
  tokenExpiresAt?: Date;
  userEmail?: string;
  userName?: string;
  label?: string | null;
  isDefault?: boolean;
  accountPlan?: string | null;
};

export type OAuthPromoteOptions = {
  mode?: 'add' | 'replace';
};

export abstract class OAuthConnectionsRepository {
  abstract findAll(): Promise<OAuthConnectionEntity[]>;
  abstract findAllByProvider(providerName: string): Promise<OAuthConnectionEntity[]>;
  abstract findDefaultByProvider(providerName: string): Promise<OAuthConnectionEntity | null>;
  abstract findByProvider(providerName: string): Promise<OAuthConnectionEntity | null>;
  abstract findById(id: string): Promise<OAuthConnectionEntity | null>;
  /** Compare-and-replace or add after validation; keeps previous connections on any failure. */
  abstract promote(
    data: OAuthConnectionCreateData,
    previous: { id: string; updatedAt: Date } | null,
    options?: OAuthPromoteOptions,
  ): Promise<OAuthConnectionEntity>;
  abstract create(data: OAuthConnectionCreateData): Promise<OAuthConnectionEntity>;
  abstract updateTokens(id: string, accessToken: string, refreshToken: string, expiresAt?: Date, idToken?: string): Promise<void>;
  abstract updateLabel(id: string, label: string | null): Promise<OAuthConnectionEntity | null>;
  abstract setDefault(id: string): Promise<OAuthConnectionEntity | null>;
  abstract updateStatusIfUnchanged(id: string, updatedAt: Date, status: OAuthConnectionStatus): Promise<boolean>;
  abstract updateStatus(id: string, status: OAuthConnectionStatus): Promise<void>;
  abstract delete(id: string): Promise<void>;
}
