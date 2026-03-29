import { Injectable } from '@nestjs/common';
import type { AgencyService } from '@/server/modules/agencies/domain/services/agency.service';
import type { AgentService } from '@/server/modules/agents/domain/services/agent.service';
import type { StepService } from '@/server/modules/steps/domain/services/step.service';
import type { CommandService } from '@/server/modules/commands/domain/services/command.service';

export interface WorkspaceServices {
  agencyService: AgencyService;
  agentService: AgentService;
  stepService: StepService;
  commandService: CommandService;
}

@Injectable()
export class WorkspaceDataBridge {
  private services: Partial<WorkspaceServices> = {};

  registerAgencyService(service: AgencyService): void {
    this.services.agencyService = service;
  }

  registerAgentService(service: AgentService): void {
    this.services.agentService = service;
  }

  registerStepService(service: StepService): void {
    this.services.stepService = service;
  }

  registerCommandService(service: CommandService): void {
    this.services.commandService = service;
  }

  getServices(): WorkspaceServices {
    const { agencyService, agentService, stepService, commandService } = this.services;

    if (!agencyService || !agentService || !stepService || !commandService) {
      const missing = [
        !agencyService && 'AgencyService',
        !agentService && 'AgentService',
        !stepService && 'StepService',
        !commandService && 'CommandService',
      ].filter(Boolean);

      throw new Error(
        `WorkspaceDataBridge: missing registrations [${missing.join(', ')}]. ` +
          'Ensure all domain modules have been initialised.',
      );
    }

    return { agencyService, agentService, stepService, commandService };
  }
}
