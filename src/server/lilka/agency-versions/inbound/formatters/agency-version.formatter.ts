import { Injectable } from '@nestjs/common';
import type { AgencyVersionEntity } from '../../domain/entities/agency-version.entity';
import type { SnapshotData } from '../../domain/dtos/agency-version.dto';
import type { AgencyVersionDetailResponse, AgencyVersionItemResponse } from '../response-dtos/agency-version.response-dto';

@Injectable()
export class AgencyVersionFormatter {
  toItemResponse(entity: AgencyVersionEntity, isCurrent: boolean): AgencyVersionItemResponse {
    return {
      id: entity.id,
      agencyId: entity.agencyId,
      versionLabel: entity.versionLabel,
      message: entity.message,
      authorName: entity.authorName,
      runCount: entity.runCount,
      createdAt: entity.createdAt instanceof Date ? entity.createdAt.toISOString() : new Date(entity.createdAt).toISOString(),
      isCurrent,
    };
  }

  toDetailResponse(entity: AgencyVersionEntity, isCurrent: boolean): AgencyVersionDetailResponse {
    const snapshot = JSON.parse(entity.snapshotJson) as SnapshotData;
    return {
      ...this.toItemResponse(entity, isCurrent),
      snapshot,
    };
  }

  toListResponse(entities: AgencyVersionEntity[]): AgencyVersionItemResponse[] {
    if (entities.length === 0) return [];
    const currentId = entities[0]?.id;
    return entities.map((entity) => this.toItemResponse(entity, entity.id === currentId));
  }
}
