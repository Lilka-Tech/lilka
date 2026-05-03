import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import type { Result } from '@/server/shared/types/result-helper.type';

import { ProjectAssetDto, type RemoveAssetInput } from '../dtos/project-asset.dto';
import { ProjectAssetRepository } from '../repositories/project-asset.repository';

export type { RemoveAssetInput };

@Injectable()
export class RemoveAssetFromProjectUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly repository: ProjectAssetRepository,
  ) {
    this.logger.setContext(RemoveAssetFromProjectUseCase.name);
  }

  async execute(data: RemoveAssetInput): Promise<Result<void>> {
    return ResultHelper.executeWithLogs(this.logger, `input=${JSON.stringify(data)}`, async () => {
      const parseResult = ProjectAssetDto.RemoveAssetInput.safeParse(data);
      if (!parseResult.success) {
        throw new BadRequestException(parseResult.error.message);
      }

      const { projectId, assetType, assetId } = parseResult.data;

      const existing = await this.repository.findByProjectAndAsset(projectId, assetType, assetId);
      if (!existing) {
        throw new NotFoundException('Asset não encontrado no registro privado');
      }

      await this.repository.delete(existing.id);
    });
  }
}
