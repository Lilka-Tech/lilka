import { Injectable, Logger } from '@nestjs/common';
import { ToolDiscoveryService } from '@/server/lilka/tools/domain/services/tool-discovery.service';
import { Result, ResultHelper } from '@/server/shared/common/result.helper';
import { ToolDiscoveryContract } from '../../domain/contracts/tool-discovery.contract';

@Injectable()
export class ToolDiscoveryAdapter extends ToolDiscoveryContract {
  private readonly logger = new Logger(ToolDiscoveryAdapter.name);

  constructor(private readonly toolDiscoveryService: ToolDiscoveryService) {
    super();
  }

  search(query: string, includeSchema: boolean, permissions: string[]): Result<any[]> {
    this.logger.log(`Searching tools via adapter: ${query}`);
    return ResultHelper.ok(this.toolDiscoveryService.search(query, includeSchema, permissions));
  }

  async execute(
    name: string,
    args: Record<string, unknown>,
    permissions: string[],
  ): Promise<Result<unknown>> {
    this.logger.log(`Executing tool via adapter: ${name}`);
    return ResultHelper.wrap(this.toolDiscoveryService.execute(name, args, permissions));
  }
}
