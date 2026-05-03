import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import type { Result } from '@/server/shared/types/result-helper.type';

import type { QueryProjectAssetsInput } from '../dtos/project-asset.dto';
import type { ProjectAssetEntity } from '../entities/project-asset.entity';
import { ProjectAssetRepository } from '../repositories/project-asset.repository';

export type { QueryProjectAssetsInput };

@Injectable()
export class QueryProjectAssetsUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly repository: ProjectAssetRepository,
  ) {
    this.logger.setContext(QueryProjectAssetsUseCase.name);
  }

  async execute(data: QueryProjectAssetsInput): Promise<Result<ProjectAssetEntity[]>> {
    return ResultHelper.executeWithLogs(this.logger, `input=${JSON.stringify(data)}`, async () => {
      const { projectId, assetType } = data;

      if (assetType) {
        return this.repository.findByProjectAndType(projectId, assetType);
      }

      return this.repository.findByProject(projectId);
    });
  }
}
