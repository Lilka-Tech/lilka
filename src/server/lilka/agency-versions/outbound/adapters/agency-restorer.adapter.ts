import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { OutputFormatEnum } from '@/server/lilka/agencies/domain/dtos/agency.dto';
import { UpdateAgencyUseCase } from '@/server/lilka/agencies/domain/use-cases/update-agency.use-case';
import { CreateStepUseCase } from '@/server/lilka/steps/domain/use-cases/create-step.use-case';
import { DeleteStepUseCase } from '@/server/lilka/steps/domain/use-cases/delete-step.use-case';
import { QueryStepsByAgencyUseCase } from '@/server/lilka/steps/domain/use-cases/query-steps-by-agency.use-case';
import { UpdateStepUseCase } from '@/server/lilka/steps/domain/use-cases/update-step.use-case';
import { AgencyRestorerContract } from '../../domain/contracts/agency-restorer.contract';
import type { SnapshotData, StepSnapshotData } from '../../domain/types/snapshot.type';

type OutputFormat = ReturnType<typeof OutputFormatEnum.parse>;

@Injectable()
export class AgencyRestorerAdapter extends AgencyRestorerContract {
  constructor(
    private readonly logger: PinoLogger,
    private readonly updateAgencyUseCase: UpdateAgencyUseCase,
    private readonly queryStepsByAgencyUseCase: QueryStepsByAgencyUseCase,
    private readonly createStepUseCase: CreateStepUseCase,
    private readonly updateStepUseCase: UpdateStepUseCase,
    private readonly deleteStepUseCase: DeleteStepUseCase,
  ) {
    super();
  }

  async restoreSnapshot(agencyId: string, snapshot: SnapshotData): Promise<void> {
    this.logger.info(`agencyId=${agencyId} steps=${snapshot.steps.length}`);
    try {
      await this.updateAgencyUseCase.execute({
        id: agencyId,
        name: snapshot.name,
        description: snapshot.description,
        outputPath: snapshot.outputPath ?? undefined,
        outputFormat: this.parseOutputFormat(snapshot.outputFormat),
        enableDirectChat: snapshot.enableDirectChat,
      });

      await this.clearExistingSteps(agencyId);

      const orderedSteps = this.orderParentsFirst(snapshot.steps);
      const nameToId = new Map<string, string>();
      for (const step of orderedSteps) {
        const parentId = step.parentStepName ? (nameToId.get(step.parentStepName) ?? undefined) : undefined;
        const created = await this.createStepUseCase.execute({
          agencyId,
          agentId: step.agentId ?? undefined,
          subAgencyId: step.subAgencyId ?? undefined,
          name: step.name,
          description: step.description ?? undefined,
          order: step.order,
          parentId,
          numberOfReexecutions: step.numberOfReexecutions ?? undefined,
          isQualityGate: false,
          maxRetries: step.maxRetries,
        });
        nameToId.set(step.name, created.id);
      }

      await this.relinkStepReferences(snapshot.steps, nameToId);
      this.logger.info('completed');
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.logger.error(`error=${error.message}`);
      throw error;
    }
  }

  private async clearExistingSteps(agencyId: string): Promise<void> {
    const current = await this.queryStepsByAgencyUseCase.execute(agencyId);
    for (const step of current) {
      if (step.returnToStepId) {
        await this.updateStepUseCase.execute({ id: step.id, returnToStepId: null });
      }
    }
    for (const step of current) {
      await this.deleteStepUseCase.execute(step.id);
    }
  }

  private async relinkStepReferences(steps: StepSnapshotData[], nameToId: Map<string, string>): Promise<void> {
    for (const step of steps) {
      const id = nameToId.get(step.name);
      if (!id) continue;
      const returnToStepId = step.returnToStepName ? (nameToId.get(step.returnToStepName) ?? null) : null;
      if (step.isQualityGate && returnToStepId) {
        await this.updateStepUseCase.execute({ id, isQualityGate: true, returnToStepId });
      } else if (returnToStepId !== null) {
        await this.updateStepUseCase.execute({ id, returnToStepId });
      }
    }
  }

  private parseOutputFormat(value: string): OutputFormat {
    const result = OutputFormatEnum.safeParse(value);
    return result.success ? result.data : 'md';
  }

  private orderParentsFirst(steps: StepSnapshotData[]): StepSnapshotData[] {
    const remaining = new Map(steps.map((s) => [s.name, s]));
    const ordered: StepSnapshotData[] = [];
    const placed = new Set<string>();
    while (remaining.size > 0) {
      let progressed = false;
      for (const [name, step] of remaining) {
        const parent = step.parentStepName;
        if (!parent || placed.has(parent) || !remaining.has(parent)) {
          ordered.push(step);
          placed.add(name);
          remaining.delete(name);
          progressed = true;
        }
      }
      if (!progressed) {
        for (const step of remaining.values()) ordered.push(step);
        break;
      }
    }
    return ordered;
  }
}
