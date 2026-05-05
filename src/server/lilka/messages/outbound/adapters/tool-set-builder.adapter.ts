import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { DiscoveryToolSetBuilder } from '@/server/lilka/tools/outbound/adapters/discovery-tool-set.builder';
import { type DomainToolSet, ToolSetBuilderContract } from '../../domain/contracts/tool-set-builder.contract';
import type { ToolPermissionInput, ToolSetBuildOptions } from '../../domain/dtos/messages.dto';
import { ToolSetBuilderService } from '../../domain/services/tool-set-builder.service';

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
    const permittedMcpNames = this.domainService.extractPermittedMcpNames(options?.mcpPermissions ?? []);
    return this.discoveryBuilder.build(permittedNames, permittedMcpNames, options?.abortSignal) as DomainToolSet;
  }
}
