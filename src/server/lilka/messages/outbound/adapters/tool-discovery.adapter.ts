import { Injectable } from '@nestjs/common';
import { ToolDiscoveryService } from '@/server/lilka/tools/domain/services/tool-discovery.service';
import { Result, ResultHelper } from '@/server/shared/helpers/result.helper';
import { ToolDiscoveryContract } from '../../domain/contracts/tool-discovery.contract';
import { PinoLogger } from 'nestjs-pino';

@Injectable()
export class ToolDiscoveryAdapter extends ToolDiscoveryContract {
  constructor(private readonly logger: PinoLogger, private readonly toolDiscoveryService: ToolDiscoveryService) {
    super();
    this.logger.setContext(ToolDiscoveryAdapter.name);
  }

  search(query: string, includeSchema: boolean, permissions: string[]): Result<any[]> {
    this.logger.info(`Searching tools via adapter: ${query}`);
    return ResultHelper.ok(this.toolDiscoveryService.search(query, includeSchema, permissions));
  }

  async execute(
    name: string,
    args: Record<string, unknown>,
    permissions: string[],
  ): Promise<Result<unknown>> {
    this.logger.info(`Executing tool via adapter: ${name}`);
    return ResultHelper.wrap(this.toolDiscoveryService.execute(name, args, permissions));
  }
}
