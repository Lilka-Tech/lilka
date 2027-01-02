import { Injectable } from '@nestjs/common';
import { OAUTH_PROVIDER_CONFIGS, type OAuthProviderConfig } from '../../domain/config/oauth-providers.config';
import type { OAuthConnectionEntity } from '../../domain/entities/oauth-connection.entity';
import type { OAuthConnectionResponse } from '../dtos/oauth-connection.dto';

@Injectable()
export class OAuthConnectionFormatter {
  toConnectionResponse(entity: OAuthConnectionEntity): OAuthConnectionResponse {
    const configs = Object.values(OAUTH_PROVIDER_CONFIGS) as OAuthProviderConfig[];
    const config = configs.find((c) => c.name === entity.providerName);

    return {
      id: entity.id,
      providerName: entity.providerName,
      displayName: config?.displayName ?? entity.providerName,
      label: entity.label ?? null,
      isDefault: Boolean(entity.isDefault),
      accountId: entity.accountId ?? null,
      userEmail: entity.userEmail ?? null,
      userName: entity.userName ?? null,
      status: entity.status,
      credentialSource: entity.credentialSource,
      createdAt: entity.createdAt.toISOString(),
    };
  }
}
