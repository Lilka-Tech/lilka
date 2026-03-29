import { Injectable, OnModuleInit } from '@nestjs/common';
import { WorkspaceDataBridge } from '@/server/modules/bridge/domain/services/workspace-data.bridge';
import { CommandService } from '../services/command.service';

@Injectable()
export class CommandWorkspaceRegistrar implements OnModuleInit {
  constructor(
    private readonly bridge: WorkspaceDataBridge,
    private readonly commandService: CommandService,
  ) {}

  onModuleInit() {
    this.bridge.registerCommandService(this.commandService);
  }
}
