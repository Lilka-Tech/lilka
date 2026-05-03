import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import type { Result } from '@/server/shared/types/result-helper.type';

import { type AddAssetInput, ProjectAssetDto } from '../dtos/project-asset.dto';
import type { ProjectAssetEntity } from '../entities/project-asset.entity';
import { AssetResolverContract } from '../contracts/asset-resolver.contract';
import { ProjectAssetRepository } from '../repositories/project-asset.repository';

export type { AddAssetInput };

@Injectable()
export class AddAssetToProjectUseCase {
  constructor(
    private readonly logger: PinoLogger,
    private readonly repository: ProjectAssetRepository,
    private readonly assetResolver: AssetResolverContract,
  ) {
    this.logger.setContext(AddAssetToProjectUseCase.name);
  }

  async execute(data: AddAssetInput): Promise<Result<ProjectAssetEntity>> {
    return ResultHelper.executeWithLogs(this.logger, `input=${JSON.stringify(data)}`, async () => {
      const parseResult = ProjectAssetDto.AddAssetInput.safeParse(data);
      if (!parseResult.success) {
        throw new BadRequestException(parseResult.error.message);
      }

      const { projectId, assetType, assetId } = parseResult.data;

      const existing = await this.repository.findByProjectAndAsset(projectId, assetType, assetId);
      if (existing) {
        throw new ConflictException('Asset já existe no registro privado');
      }

      const resolved = await this.assetResolver.resolveAsset(assetType, assetId);
      if (!resolved || !resolved.exists) {
        throw new NotFoundException('Asset referenciado não existe');
      }

      return this.repository.create({
        projectId,
        assetType,
        assetId,
        origin: 'local',
        sourceListingId: null,
      });
    });
  }
}
