import { ToolCallPermissionEntity } from '../entities/tool-call-permission.entity';

export abstract class ToolCallPermissionRepository {
  abstract givePermission(permission: ToolCallPermissionEntity): Promise<ToolCallPermissionEntity>;
  abstract removePermission(entity: ToolCallPermissionEntity): Promise<void>;
}
