import { Injectable } from '@nestjs/common';

export type CatalogArtifactSnapshot = {
  id: string;
  artifactKey: string;
  ref: string;
  kind: string;
  version: string | null;
  publisherId: string;
  payload: Record<string, unknown>;
  createdAt?: Date;
};

export type SaveCatalogArtifactInput = {
  ref: string;
  kind: string;
  version: string | null;
  publisherId: string;
  payload: Record<string, unknown>;
};

@Injectable()
export abstract class CatalogArtifactStore {
  abstract findArtifactById(id: string): Promise<CatalogArtifactSnapshot | null>;
  abstract findArtifactByRefAndVersion(ref: string, version: string | null): Promise<CatalogArtifactSnapshot | null>;
  abstract saveArtifact(input: SaveCatalogArtifactInput): Promise<CatalogArtifactSnapshot>;
  abstract grantEntitlement(ref: string, userId: string, source?: string): Promise<void>;
  abstract hasEntitlement(ref: string, userId: string | null): Promise<boolean>;
}
