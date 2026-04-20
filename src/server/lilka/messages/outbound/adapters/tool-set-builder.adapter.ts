import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { DiscoveryToolSetBuilder } from '@/server/lilka/tools/outbound/adapters/discovery-tool-set.builder';
import { type DomainToolSet, ToolSetBuilderContract } from '../../domain/contracts/tool-set-builder.contract';
import { ToolSetBuilderService } from '../../domain/services/tool-set-builder.service';
import type { ToolPermissionInput, ToolSetBuildOptions } from '../../domain/types/tool-set-builder.type';

@Injectable()
export class ToolSetBuilderAdapter implements ToolSetBuilderContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly domainService: ToolSetBuilderService,
    private readonly discoveryBuilder: DiscoveryToolSetBuilder,
  ) {}

  buildToolSet(permissions: ToolPermissionInput[], options?: ToolSetBuildOptions): DomainToolSet {
    this.logger.info(`input=permissions.length=${permissions.length}`);
    const permittedNames = this.domainService.extractPermittedNames(permissions, options);
    return this.discoveryBuilder.build(permittedNames) as DomainToolSet;
  }
}
