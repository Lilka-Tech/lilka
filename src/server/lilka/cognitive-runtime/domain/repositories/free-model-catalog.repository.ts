import type { UUID } from '@/server/shared/types/uuid';

export type FreeModelCatalogEntry = {
  id: UUID;
  pricePerMTokensIn?: number | null;
  pricePerMTokensOut?: number | null;
  provider?: { name?: string | null; apiKey?: string | null } | null;
};

export type FreeAcpCatalogEntry = {
  id: UUID;
  registryId?: string | null;
  lastTestStatus?: string | null;
};

export abstract class FreeModelCatalogRepository {
  abstract find(options: { relations: { provider: true } }): Promise<FreeModelCatalogEntry[]>;
}

export abstract class FreeAcpCatalogRepository {
  abstract find(): Promise<FreeAcpCatalogEntry[]>;
}
