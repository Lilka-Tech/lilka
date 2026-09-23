export interface OperationalResult {
  stdout?: string;
  stderr?: string;
  exitCode?: number;
  output?: unknown;
}

interface ControlledProcessPort {
  execute(input: { argv: string[]; cwd: string; timeoutMs: number; outputLimit: number; signal?: AbortSignal }): Promise<OperationalResult>;
}

interface ScriptPort {
  resolve(id: string): Promise<{ argv: string[]; allowedArgs?: string[]; arguments?: Array<{ required: boolean; type: string }> } | null>;
}

interface ToolPort {
  execute(name: string, input: unknown, signal?: AbortSignal): Promise<unknown>;
}

interface McpPort {
  execute(server: string, toolName: string, input: unknown, signal?: AbortSignal): Promise<unknown>;
}

interface AuthorityPort {
  assertAllowed(kind: 'command' | 'script' | 'tool' | 'mcp', reference: string): void | Promise<void>;
}

export class OperationalActionAdapters {
  constructor(
    private readonly process: ControlledProcessPort,
    private readonly scripts: ScriptPort,
    private readonly tools: ToolPort,
    private readonly mcps: McpPort,
    private readonly authority: AuthorityPort,
  ) {}

  async command(input: { argv: string[]; projectCwd: string; timeoutMs: number; outputLimit: number; signal?: AbortSignal }): Promise<OperationalResult> {
    await this.authority.assertAllowed('command', input.argv[0] ?? '');
    return this.executeProcess(input);
  }

  async script(input: {
    scriptId: string;
    args: string[];
    projectCwd: string;
    timeoutMs: number;
    outputLimit: number;
    signal?: AbortSignal;
  }): Promise<OperationalResult> {
    this.validateScriptInput(input);
    await this.authority.assertAllowed('script', input.scriptId);
    const script = await this.scripts.resolve(input.scriptId);
    if (!script) throw new Error('HOOK_SCRIPT_NOT_FOUND');
    if (script.arguments && !validateScriptArguments(input.args, script.arguments)) throw new Error('HOOK_SCRIPT_INVALID_ARGUMENTS');
    if (script.allowedArgs && input.args.some((arg) => !script.allowedArgs?.includes(arg))) throw new Error('HOOK_SCRIPT_INVALID_ARGUMENTS');
    if (input.signal?.aborted) throw new Error('HOOK_SCRIPT_CANCELLED');
    const result = await this.executeProcess({ ...input, argv: [...script.argv, ...input.args] });
    return {
      ...result,
      stdout: result.stdout?.slice(0, input.outputLimit),
      stderr: result.stderr?.slice(0, input.outputLimit),
    };
  }

  private validateScriptInput(input: { scriptId: string; args: string[]; timeoutMs: number; outputLimit: number; signal?: AbortSignal }): void {
    if (input.signal?.aborted) throw new Error('HOOK_SCRIPT_CANCELLED');
    if (!input.scriptId || input.args.length > 128 || input.args.some((arg) => typeof arg !== 'string' || arg.length > 2_000))
      throw new Error('HOOK_SCRIPT_INVALID_ARGUMENTS');
    if (
      !Number.isInteger(input.timeoutMs) ||
      input.timeoutMs < 1 ||
      input.timeoutMs > 3_600_000 ||
      !Number.isInteger(input.outputLimit) ||
      input.outputLimit < 1 ||
      input.outputLimit > 10_000_000
    )
      throw new Error('HOOK_SCRIPT_INVALID_LIMITS');
  }

  async tool(input: { toolName: string; payload: unknown; signal?: AbortSignal }): Promise<OperationalResult> {
    await this.authority.assertAllowed('tool', input.toolName);
    return { output: await this.tools.execute(input.toolName, input.payload, input.signal) };
  }

  async mcp(input: { server: string; toolName: string; payload: unknown; signal?: AbortSignal }): Promise<OperationalResult> {
    await this.authority.assertAllowed('mcp', input.server);
    return { output: await this.mcps.execute(input.server, input.toolName, input.payload, input.signal) };
  }

  private async executeProcess(input: {
    argv: string[];
    projectCwd: string;
    timeoutMs: number;
    outputLimit: number;
    signal?: AbortSignal;
  }): Promise<OperationalResult> {
    const result = await this.process.execute({
      argv: input.argv,
      cwd: input.projectCwd,
      timeoutMs: input.timeoutMs,
      outputLimit: input.outputLimit,
      signal: input.signal,
    });
    if (result.exitCode !== undefined && result.exitCode !== 0) throw new Error('HOOK_PROCESS_NON_ZERO_EXIT');
    return result;
  }
}

import { validateScriptArguments } from './registered-skill-script.catalog';
