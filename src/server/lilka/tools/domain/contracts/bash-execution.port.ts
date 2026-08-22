/**
 * Port for executing shell commands. Outbound adapters implement this contract.
 */
export abstract class BashExecutionPort {
  abstract runBash(command: string, timeout?: number, abortSignal?: AbortSignal, cwd?: string): Promise<string>;
  abstract runBashWithArgs(command: string, args: string[], timeout?: number, abortSignal?: AbortSignal, cwd?: string): Promise<string>;
}
