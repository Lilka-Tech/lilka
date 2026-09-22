import {
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from "@nestjs/common";
import type { RuntimeInspectionPort } from "@/server/shared/modules/runtime/runtime-inspection.port";
import type { ClosedConversationSessionService } from "../../domain/services/closed-conversation-session.service";

@Injectable()
export class RuntimeInspectionAdapter implements OnModuleInit, OnModuleDestroy {
  constructor(
    private readonly sessions: ClosedConversationSessionService,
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
    return Promise.resolve({
      operation: request.operation,
      available: false,
      reason: "operation inspection is provided by hook execution traces",
    });
  }
}
