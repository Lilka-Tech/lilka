import { spawn } from 'node:child_process';
import { platform } from 'node:os';
import { Injectable, Optional } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { BehaviorHookBindingEntity } from '@/server/lilka/system-behaviors/domain/entities/behavior-hook-binding.entity';
import { parseHookCommandOutput } from '@/server/shared/helpers/hook-command-output.helper';
import { assertSystem2Allowed } from '@/server/shared/modules/ai/system2-execution-policy';
import type { HookHandler, LifecycleHookPayload } from '@/server/shared/types/lifecycle-hook';

export type HookCommandResult = { stdout: string; exitCode: number };

@Injectable()
export class HookCommandExecutorService {
  constructor(
    @InjectPinoLogger(HookCommandExecutorService.name)
    private readonly logger: PinoLogger,
  ) {}

  async executeWithOutput(binding: BehaviorHookBindingEntity, handler: HookHandler, payload: LifecycleHookPayload): Promise<HookCommandResult> {
    assertSystem2Allowed('opaque_hook_command');
    const command = (platform() === 'win32' ? handler.commandWindows : handler.command)?.trim() ?? handler.command?.trim();
    if (!command) return { stdout: '', exitCode: 0 };

    if (process.env.LILKA_HOOK_ALLOW_SHELL !== 'true') {
      throw new Error('Shell hook commands are disabled unless LILKA_HOOK_ALLOW_SHELL=true');
    }

    return this.spawnShell(command, handler, payload, binding);
  }

  async execute(binding: BehaviorHookBindingEntity, handler: HookHandler, payload: LifecycleHookPayload): Promise<void> {
    const result = await this.executeWithOutput(binding, handler, payload);
    if (result.exitCode !== 0) {
      throw new Error(`Hook command exited with code ${result.exitCode}`);
    }
  }

  private spawnShell(command: string, handler: HookHandler, payload: LifecycleHookPayload, binding: BehaviorHookBindingEntity): Promise<HookCommandResult> {
    const stdinPayload = JSON.stringify({
      hook_event_name: payload.hookEvent,
      session_id: payload.sessionId ?? payload.conversationId ?? null,
      cwd: payload.cwd ?? null,
      conversation_id: payload.conversationId ?? null,
      message_id: payload.messageId ?? null,
      tool_name: payload.toolName ?? null,
      tool_input: payload.toolInput ?? null,
      user_prompt: payload.userPrompt ?? null,
      model: payload.model ?? null,
      behavior_key: binding.behaviorKey,
      hook_binding_id: binding.id,
    });
    const timeoutMs = (handler.timeoutSec ?? 600) * 1000;
    const limit = handler.additionalContextLimit ?? 12_000;

    return new Promise((resolve, reject) => {
      const child = spawn(command, { shell: true, cwd: payload.cwd ?? process.cwd(), stdio: ['pipe', 'pipe', 'pipe'] });
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (chunk) => {
        stdout += String(chunk);
      });
      child.stderr.on('data', (chunk) => {
        stderr += String(chunk);
      });
      child.stdin.write(stdinPayload);
      child.stdin.end();
      const timer = setTimeout(() => {
        child.kill('SIGTERM');
        reject(new Error(`Hook command timed out after ${handler.timeoutSec ?? 600}s`));
      }, timeoutMs);
      child.on('error', (error) => {
        clearTimeout(timer);
        reject(error);
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (code === 0) {
          resolve({ stdout: parseHookCommandOutput(stdout, limit), exitCode: 0 });
          return;
        }
        this.logger.warn({ bindingId: binding.id, code, stderr: stderr.trim() }, 'Hook shell command failed');
        reject(new Error(stderr.trim() || `Hook command exited with code ${code}`));
      });
    });
  }
}
