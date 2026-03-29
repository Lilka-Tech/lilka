import { Injectable, OnModuleInit } from '@nestjs/common';
import { WorkspaceDataBridge } from '@/server/modules/bridge/domain/services/workspace-data.bridge';
import { StepService } from '../services/step.service';

@Injectable()
export class StepWorkspaceRegistrar implements OnModuleInit {
  constructor(
    private readonly bridge: WorkspaceDataBridge,
    private readonly stepService: StepService,
  ) {}

  onModuleInit() {
    this.bridge.registerStepService(this.stepService);
  }
}
