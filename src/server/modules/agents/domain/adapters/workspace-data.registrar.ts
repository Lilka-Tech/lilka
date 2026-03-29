import { Injectable, OnModuleInit } from '@nestjs/common';
import { WorkspaceDataBridge } from '@/server/modules/bridge/domain/services/workspace-data.bridge';
import { AgentService } from '../services/agent.service';

@Injectable()
export class AgentWorkspaceRegistrar implements OnModuleInit {
  constructor(
    private readonly bridge: WorkspaceDataBridge,
    private readonly agentService: AgentService,
  ) {}

  onModuleInit() {
    this.bridge.registerAgentService(this.agentService);
  }
}
