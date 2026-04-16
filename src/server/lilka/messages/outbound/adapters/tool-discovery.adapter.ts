import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { ToolDiscoveryService } from '@/server/lilka/tools/domain/services/tool-discovery.service';
import type { ToolSearchResult } from '@/server/lilka/tools/domain/types/tool-search-result.type';
import { ResultHelper } from '@/server/shared/helpers/result.helper';
import type { Result } from '@/server/shared/types/result-helper.type';
import { ToolDiscoveryContract } from '../../domain/contracts/tool-discovery.contract';

@Injectable()
export class ToolDiscoveryAdapter extends ToolDiscoveryContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly toolDiscoveryService: ToolDiscoveryService,
  ) {
    super();
  }

  search(query: string, includeSchema: boolean, permissions: string[]): Result<ToolSearchResult[]> {
    this.logger.info(`query=${query} includeSchema=${includeSchema} permissions=${permissions.length}`);
    try {
      const result = this.toolDiscoveryService.search(query, includeSchema, permissions);
      this.logger.info(`completed`);
      return ResultHelper.ok(result);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      return ResultHelper.fail(error);
    }
  }

  async execute(name: string, args: Record<string, unknown>, permissions: string[]): Promise<Result<unknown>> {
    this.logger.info(`name=${name} args=${JSON.stringify(args).slice(0, 100)} permissions=${permissions.length}`);
    try {
      const result = await this.toolDiscoveryService.execute(name, args, permissions);
      this.logger.info(`completed`);
      return ResultHelper.ok(result);
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      return ResultHelper.fail(error);
    }
  }
}
