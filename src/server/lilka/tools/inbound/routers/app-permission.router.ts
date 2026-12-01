import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import {
  type AlwaysAllowAppInput,
  AlwaysAllowAppResponseSchema,
  AlwaysAllowAppSchema,
  AppPermissionListResponseSchema,
  type RevokeAppInput,
  RevokeAppSchema,
} from '@/server/lilka/tools/inbound/dtos/app-permission.dto';
import { AppPermissionPolicy } from '@/server/lilka/tools/outbound/tools/system/computer-use/permissions/app-permission.policy';
import { readObservedSystemPermissions } from '@/server/lilka/tools/outbound/tools/system/computer-use/permissions/system-permission-observer';
import { SystemPermissionSnapshotSchema } from '@/server/shared/schemas/system-permission-status';

/**
 * tRPC router exposing the Computer Use per-app always-allow list to the desktop
 * UI (Settings > Computer Use). Backed by the same `AppPermissionPolicy` the
 * tools use, so the UI and the agent share one persisted allow-list.
 */
@Router()
export class AppPermissionRouter {
  constructor(
    @InjectPinoLogger(AppPermissionRouter.name)
    private readonly logger: PinoLogger,
    private readonly permissions: AppPermissionPolicy,
  ) {}

  @Query({ output: SystemPermissionSnapshotSchema })
  async systemPermissions() {
    return readObservedSystemPermissions();
  }

  @Query({ output: AppPermissionListResponseSchema })
  async listAppPermissions() {
    this.logger.debug('listing computer-use app permissions');
    return { alwaysAllowed: this.permissions.listAlwaysAllowed() };
  }

  @Mutation({ input: AlwaysAllowAppSchema, output: AlwaysAllowAppResponseSchema })
  async alwaysAllowApp(@Input() input: AlwaysAllowAppInput) {
    const granted = this.permissions.alwaysAllow(input.appName);
    this.logger.info(`always-allow app "${input.appName}" granted=${granted}`);
    return {
      granted,
      ...(granted ? {} : { reason: 'blocked' as const }),
      alwaysAllowed: this.permissions.listAlwaysAllowed(),
    };
  }

  @Mutation({ input: RevokeAppSchema, output: AppPermissionListResponseSchema })
  async revokeApp(@Input() input: RevokeAppInput) {
    this.permissions.revoke(input.appName);
    this.logger.info(`revoked app "${input.appName}"`);
    return { alwaysAllowed: this.permissions.listAlwaysAllowed() };
  }
}
