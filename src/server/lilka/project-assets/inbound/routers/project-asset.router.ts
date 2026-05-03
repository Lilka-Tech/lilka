import { PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import { ProjectAssetDto } from '@/server/lilka/project-assets/domain/dtos/project-asset.dto';
import type { AddAssetInput, QueryProjectAssetsInput, RemoveAssetInput } from '@/server/lilka/project-assets/domain/dtos/project-asset.dto';
import { ProjectAssetResponseDto } from '@/server/lilka/project-assets/inbound/response-dtos/project-asset.response-dto';
import { DomainErrorMapper } from '@/server/shared/common/middleware/domain-error.mapper';
import { AddAssetToProjectUseCase } from '../../domain/use-cases/add-asset-to-project.use-case';
import { QueryProjectAssetsUseCase } from '../../domain/use-cases/query-project-assets.use-case';
import { RemoveAssetFromProjectUseCase } from '../../domain/use-cases/remove-asset-from-project.use-case';
import { ProjectAssetFormatter } from '../formatters/project-asset.formatter';

@Router({ alias: 'projectAssetRouter' })
export class ProjectAssetRouter {
  constructor(
    private readonly logger: PinoLogger,
    private readonly queryProjectAssetsUseCase: QueryProjectAssetsUseCase,
    private readonly addAssetToProjectUseCase: AddAssetToProjectUseCase,
    private readonly removeAssetFromProjectUseCase: RemoveAssetFromProjectUseCase,
    private readonly projectAssetFormatter: ProjectAssetFormatter,
    private readonly domainErrorMapper: DomainErrorMapper,
  ) {
    this.logger.setContext(ProjectAssetRouter.name);
  }

  @Query({
    input: ProjectAssetDto.QueryProjectAssetsInput,
    output: ProjectAssetResponseDto.QueryProjectAssetsOutput,
  })
  async queryProjectAssets(@Input() data: QueryProjectAssetsInput) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const [assets, err] = await this.queryProjectAssetsUseCase.execute(data);
      if (err) throw err;
      const result = this.projectAssetFormatter.toListResponse(assets ?? []);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: ProjectAssetDto.AddAssetInput,
    output: ProjectAssetResponseDto.MutationAddAssetOutput,
  })
  async addAssetToProject(@Input() data: AddAssetInput) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const [asset, err] = await this.domainErrorMapper.runMapped(() => this.addAssetToProjectUseCase.execute(data));
      if (err || !asset) throw err || new Error('Failed to add asset to project');
      const result = this.projectAssetFormatter.toItemResponse(asset);
      this.logger.info(`completed`);
      return result;
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  @Mutation({
    input: ProjectAssetDto.RemoveAssetInput,
    output: ProjectAssetResponseDto.MutationRemoveAssetOutput,
  })
  async removeAssetFromProject(@Input() data: RemoveAssetInput) {
    this.logger.info(`input=${JSON.stringify(data)}`);
    try {
      const [, err] = await this.domainErrorMapper.runMapped(() => this.removeAssetFromProjectUseCase.execute(data));
      if (err) throw err;
      this.logger.info(`completed`);
      return { success: true };
    } catch (err) {
      this.logger.error(`error=${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }
}
