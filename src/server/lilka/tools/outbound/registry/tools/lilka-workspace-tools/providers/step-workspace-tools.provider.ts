import { Injectable } from '@nestjs/common';
import { ToolRegistry } from '@server/lilka/tools/outbound/ports/tool.registry';
import { StepService } from '@/server/lilka/steps/domain/services/step.service';
import { BaseWorkspaceTools } from '../workspace-tools.base';
import { WorkspaceToolsMappers } from '../workspace-tools.mappers';
import { WorkspaceToolResultHelper } from './workspace-tool-result.helper';

@Injectable()
export class StepWorkspaceTools extends BaseWorkspaceTools {
  constructor(
    protected readonly toolRegistry: ToolRegistry,
    private readonly stepService: StepService,
    private readonly workspaceMappers: WorkspaceToolsMappers,
    private readonly resultHelper: WorkspaceToolResultHelper,
  ) {
    super(toolRegistry);
  }

  registerAll(): void {
    this.register('list_steps', async ({ agencyId }: { agencyId: string }) => {
      const steps = await this.stepService.queryStepsByAgency(agencyId);
      return steps.map((step) => this.workspaceMappers.mapStepSummary(step));
    });

    this.register(
      'create_step',
      async ({
        agencyId,
        name,
        order,
        agentId,
        description,
      }: {
        agencyId: string;
        name: string;
        order?: number;
        agentId?: string;
        description?: string;
      }) => {
        const step = await this.stepService.createStep({
          agencyId,
          name,
          order,
          agentId,
          description,
        });
        return this.resultHelper.build('step', 'created', {
          id: step.id,
          name: step.name,
          navigateTo: { panel: 'AGENCY_DETAIL', agencyId },
        });
      },
    );

    this.register(
      'add_parallel_step',
      async ({
        agencyId,
        parentStepId,
        name,
      }: {
        agencyId: string;
        parentStepId: string;
        name: string;
      }) => {
        const step = await this.stepService.createStep({ agencyId, name, parentId: parentStepId });
        return this.resultHelper.build('step', 'created', {
          id: step.id,
          name: step.name,
          navigateTo: { panel: 'AGENCY_DETAIL', agencyId },
        });
      },
    );

    this.register(
      'set_step_sub_agency',
      async ({ stepId, subAgencyId }: { stepId: string; subAgencyId: string }) => {
        const step = await this.stepService.updateStep({ id: stepId, subAgencyId });
        return this.resultHelper.build('step', 'updated', {
          id: step?.id,
          name: step?.name,
        });
      },
    );

    this.register(
      'update_step',
      async ({
        id,
        name,
        description,
        agentId,
        subAgencyId,
        numberOfReexecutions,
      }: {
        id: string;
        name?: string;
        description?: string;
        agentId?: string;
        subAgencyId?: string | null;
        numberOfReexecutions?: number;
      }) => {
        const step = await this.stepService.updateStep({
          id,
          name,
          description,
          agentId,
          subAgencyId,
          numberOfReexecutions,
        });
        return this.resultHelper.build('step', 'updated', {
          id: step?.id,
          name: step?.name,
        });
      },
    );

    this.register('delete_step', async ({ id }: { id: string }) => {
      const step = await this.stepService.queryStepById(id);
      await this.stepService.deleteStep(id);
      return this.resultHelper.build('step', 'deleted', {
        id,
        name: step?.name,
      });
    });
  }
}
