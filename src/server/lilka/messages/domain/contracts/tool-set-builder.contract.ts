import type { ToolCallPermissionEntity } from '@/server/lilka/agents/capabilities/domain/entities/tool-call-permission.entity';
import type { DomainToolSet, ToolSetBuildOptions } from '@/server/shared/types/message-generation.type';

export abstract class ToolSetBuilderContract {
  abstract buildToolSet(permissions: ToolCallPermissionEntity[], options?: ToolSetBuildOptions): Promise<DomainToolSet>;
}
