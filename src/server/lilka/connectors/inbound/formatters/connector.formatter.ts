import { Injectable } from '@nestjs/common';
import type { ConnectorEntity } from '../../domain/entities/connector.entity';

@Injectable()
export class ConnectorFormatter {
  format(entity: ConnectorEntity) {
    return {
      id: entity.id,
      providerSlug: entity.providerSlug,
      displayName: entity.displayName,
      authMethod: entity.authMethod,
      status: entity.status,
      accountLabel: entity.accountLabel ?? undefined,
      providerConfig: entity.providerConfig ?? undefined,
      oauthConnectionId: entity.oauthConnectionId ?? undefined,
      createdAt: entity.createdAt.toISOString(),
      updatedAt: entity.updatedAt.toISOString(),
    };
  }

  formatMany(entities: ConnectorEntity[]) {
    return entities.map((e) => this.format(e));
  }
}
