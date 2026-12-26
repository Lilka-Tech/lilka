import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AmbientCaptureModule } from '../ambient-capture/ambient-capture.module';
import { McpsModule } from '../mcps/mcps.module';
import { ModelEnginesModule } from '../models/model-engines.module';
import { ToolsModule } from '../tools/tools.module';
import { UserSettingsModule } from '../user-settings/user-settings.module';
import { HandoffConfigService } from './application/services/handoff-config.service';
import { HandoffMicroBatchExecutorService } from './application/services/handoff-micro-batch-executor.service';
import { HandoffModelPreflightService } from './application/services/handoff-model-preflight.service';
import { HandoffPlaybookService } from './application/services/handoff-playbook.service';
import { HandoffSafetyService } from './application/services/handoff-safety.service';
import { HandoffSessionService } from './application/services/handoff-session.service';
import { HandoffSessionBusService } from './application/services/handoff-session-bus.service';
import { DesktopControlPort } from './domain/contracts/desktop-control.port';
import { HandoffPlaybookEntity } from './domain/entities/handoff-playbook.entity';
import { HandoffSessionEntity } from './domain/entities/handoff-session.entity';
import { HandoffRepository } from './domain/repositories/handoff.repository';
import { HandoffWsController } from './inbound/controllers/handoff-ws.controller';
import { HandoffRouter } from './inbound/routers/handoff.router';
import { CanonicalComposableBrainAdapter } from './outbound/adapters/canonical-composable-brain.adapter';
import { HandoffTtsAdapter } from './outbound/adapters/handoff-tts.adapter';
import { LiveStreamBrainAdapter } from './outbound/adapters/live-stream-brain.adapter';
import { OpenComputerUseMcpAdapter } from './outbound/adapters/open-computer-use-mcp.adapter';
import { WorkBrowserShortcutAdapter } from './outbound/adapters/work-browser-shortcut.adapter';

@Module({
  imports: [
    TypeOrmModule.forFeature([HandoffSessionEntity, HandoffPlaybookEntity]),
    AmbientCaptureModule,
    ModelEnginesModule,
    McpsModule,
    ToolsModule,
    UserSettingsModule,
  ],
  providers: [
    HandoffRepository,
    HandoffConfigService,
    HandoffSessionBusService,
    HandoffSafetyService,
    HandoffPlaybookService,
    HandoffModelPreflightService,
    OpenComputerUseMcpAdapter,
    {
      provide: DesktopControlPort,
      useExisting: OpenComputerUseMcpAdapter,
    },
    WorkBrowserShortcutAdapter,
    CanonicalComposableBrainAdapter,
    LiveStreamBrainAdapter,
    HandoffTtsAdapter,
    HandoffMicroBatchExecutorService,
    HandoffSessionService,
    HandoffWsController,
    HandoffRouter,
  ],
})
export class HandoffModule {}
