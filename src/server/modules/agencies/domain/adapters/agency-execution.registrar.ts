import { Injectable, OnModuleInit } from '@nestjs/common';
import { AgencyExecutionBridge } from '@/server/modules/bridge/domain/services/agency-execution.bridge';
import { AgencyService } from '../services/agency.service';

@Injectable()
export class AgencyExecutionRegistrar implements OnModuleInit {
  constructor(
    private readonly bridge: AgencyExecutionBridge,
    private readonly agencyService: AgencyService,
  ) {}

  onModuleInit() {
    this.bridge.register((params) =>
      this.agencyService.executeAgency(
        { agencyId: params.agencyId, input: params.input },
        { taskId: params.taskId },
      ),
    );
  }
}
