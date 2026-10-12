export abstract class SkillExecutionContract {
  abstract execAsync(
    command: string,
    args: string[],
    options?: { timeout?: number; cwd?: string; env?: Record<string, string> },
  ): Promise<{ stdout: string; stderr: string }>;
}
