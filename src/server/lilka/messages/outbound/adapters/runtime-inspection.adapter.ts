import { Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { DecisionOrchestratorService } from '@/server/lilka/cognitive-runtime/domain/services/decision-orchestrator.service';
import { RuntimeInspectionPort } from '@/server/shared/modules/runtime/runtime-inspection.port';
import { ClosedConversationSessionService } from '../../domain/services/closed-conversation-session.service';

@Injectable()
export class RuntimeInspectionAdapter implements OnModuleInit, OnModuleDestroy {
  constructor(
    private readonly sessions: ClosedConversationSessionService,
    private readonly decisions: DecisionOrchestratorService,
    private readonly port: RuntimeInspectionPort,
  ) {}
  onModuleInit() {
    this.port.register(this);
  }
  onModuleDestroy() {
    this.port.unregister(this);
  }
  inspectCapabilities(request: any) {
    return this.sessions.inspectCapabilities(request);
  }
  inspectClosedSession(request: any) {
    return this.sessions.inspect(request);
  }
  inspectOperation(request: any) {
    return this.decisions.inspectOperation(
      { agent: request.agent as never, domain: request.domain, state: request.state as never, context: { selectedToolName: request.selectedToolName } },
      request.operation,
    );
  }
}
