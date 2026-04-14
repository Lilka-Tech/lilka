import { Injectable } from '@nestjs/common';

export interface WorkspaceToolResult {
  success: true;
  entity: string;
  action: string;
  id?: string;
  name?: string;
  navigateTo?: Record<string, unknown>;
  [extra: string]: unknown;
}

export interface WorkspaceToolResultOptions {
  id?: string | null;
  name?: string | null;
  navigateTo?: Record<string, unknown>;
  extra?: Record<string, unknown>;
}

@Injectable()
export class WorkspaceToolResultHelper {
  build(
    entity: string,
    action: string,
    options: WorkspaceToolResultOptions = {},
  ): WorkspaceToolResult {
    const { id, name, navigateTo, extra } = options;
    return {
      success: true,
      entity,
      action,
      ...(id ? { id } : {}),
      ...(name ? { name } : {}),
      ...(navigateTo ? { navigateTo } : {}),
      ...(extra ?? {}),
    };
  }
}
