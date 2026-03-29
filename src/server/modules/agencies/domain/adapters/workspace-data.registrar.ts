import { Injectable, OnModuleInit } from '@nestjs/common';
import { WorkspaceDataBridge } from '@/server/modules/bridge/domain/services/workspace-data.bridge';
import { AgencyService } from '../services/agency.service';

@Injectable()
export class AgencyWorkspaceRegistrar implements OnModuleInit {
  constructor(
    private readonly bridge: WorkspaceDataBridge,
    private readonly agencyService: AgencyService,
  ) {}

  onModuleInit() {
    this.bridge.registerAgencyService(this.agencyService);
  }
}
