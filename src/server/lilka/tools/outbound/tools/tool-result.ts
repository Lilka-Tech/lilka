export interface WorkspaceToolResult {
  success: true;
  entity: string;
  action: string;
  id?: string;
  name?: string;
  navigateTo?: Record<string, unknown>;
  [extra: string]: unknown;
}

export interface WorkspaceToolFailure {
  success: false;
  error: string;
  code: string;
  cause: string;
  nextStep: string;
  details?: Record<string, unknown>;
}

export interface WorkspaceToolResultOptions {
  id?: string | null;
  name?: string | null;
  navigateTo?: Record<string, unknown>;
  extra?: Record<string, unknown>;
}

export interface WorkspaceToolFailureOptions {
  error: string;
  code?: string;
  cause?: string;
  nextStep?: string;
  details?: Record<string, unknown>;
}

export class WorkspaceToolResultHelper {
  static build(entity: string, action: string, options: WorkspaceToolResultOptions = {}): WorkspaceToolResult {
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

  static fail(options: WorkspaceToolFailureOptions): WorkspaceToolFailure {
    return {
      success: false,
      error: options.error,
      code: options.code ?? 'WORKSPACE_TOOL_ERROR',
      cause: options.cause ?? 'The workspace tool could not complete with the provided input or current configuration.',
      nextStep: options.nextStep ?? 'Review the tool output, correct the input or configuration, then retry the tool call.',
      ...(options.details ? { details: options.details } : {}),
    };
  }
}
