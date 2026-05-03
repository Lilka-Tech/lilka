import { Injectable } from '@nestjs/common';
import type { ProjectAssetEntity } from '../../domain/entities/project-asset.entity';
import type { ProjectAssetItemResponse } from '../response-dtos/project-asset.response-dto';

@Injectable()
export class ProjectAssetFormatter {
  toItemResponse(entity: ProjectAssetEntity): ProjectAssetItemResponse {
    return {
      id: entity.id,
      projectId: entity.projectId,
      assetType: entity.assetType,
      assetId: entity.assetId,
      origin: entity.origin,
      sourceListingId: entity.sourceListingId ?? null,
      addedById: entity.addedById ?? null,
      createdAt: entity.createdAt.toISOString(),
      updatedAt: entity.updatedAt.toISOString(),
    };
  }

  toListResponse(entities: ProjectAssetEntity[]): ProjectAssetItemResponse[] {
    return entities.map((entity) => this.toItemResponse(entity));
  }
}
