import { describe, expect, it } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { dirname } from 'node:path';
import type { AgentEntity } from '@/server/lilka/agents/domain/entities/agent.entity';
import { AcpUserPromptCoordinator } from '@/server/lilka/messages/domain/services/acp-user-prompt-coordinator.service';
import { StreamIdlePauseTracker } from '@/server/lilka/messages/domain/services/stream-idle-pause-tracker.service';
import type { AcpLiveConnection } from '@/server/lilka/messages/outbound/adapters/acp-live-connection.type';
import { AcpProcessManager } from '@/server/lilka/messages/outbound/adapters/acp-process-manager.adapter';
import { AcpStreamAdapter } from '@/server/lilka/messages/outbound/adapters/acp-stream.adapter';
import { FileValidationService } from '@/server/shared/modules/filesystem/file-validation.service';

/**
 * End-to-end validation against the REAL `cursor-agent acp` process. Because Lilka advertises
 * `clientCapabilities._meta.parameterizedModelPicker: true` in `initialize`, Cursor exposes the
 * per-model parameters (reasoning effort, context window, thinking) as first-class config options —
 * exactly the selectable controls Zed shows. This test proves the real agent exposes `effort` as a
 * separate config option and accepts an independent `session/set_config_option` for it.
 * Skips automatically when cursor-agent is missing or not logged in.
 */
function cursorAgentAvailable(): boolean {
  try {
    const which = spawnSync('cursor-agent', ['--version'], { encoding: 'utf8', timeout: 15_000 });
    if (which.status !== 0) return false;
    const status = spawnSync('cursor-agent', ['status'], { encoding: 'utf8', timeout: 20_000 });
    return status.status === 0 && /logged in/i.test(`${status.stdout}${status.stderr}`);
  } catch {
    return false;
  }
}

function createLoggerMock() {
  const noop = () => {};
  return { info: noop, warn: noop, error: noop, debug: noop, trace: noop, fatal: noop, setContext: noop } as never;
}

function createAdapter(): AcpStreamAdapter {
  return new AcpStreamAdapter(
    new AcpProcessManager(createLoggerMock()),
    new FileValidationService(createLoggerMock()),
    { getSchema: () => null, execute: async () => ({}), listAll: () => [], has: () => false } as never,
    { get: () => undefined, getAll: () => ({}), register: () => undefined, unregister: () => undefined, values: () => [] } as never,
    { assertExecutableAllowed: () => undefined } as never,
    new AcpUserPromptCoordinator(),
    new StreamIdlePauseTracker(),
    createLoggerMock(),
  );
}

function resolveTrustedWorkspaceCwd(): string {
  const common = spawnSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8' });
  const raw = common.status === 0 ? common.stdout.trim() : '';
  if (raw.endsWith('/.git')) return dirname(raw);
  return process.cwd();
}

function cursorAgent(): AgentEntity {
  return {
    id: 'cursor-e2e',
    acpCommand: 'cursor-agent',
    acpArgs: JSON.stringify(['acp']),
    acpEnv: null,
    toolCallPermissions: [],
  } as unknown as AgentEntity;
}

const available = cursorAgentAvailable();
const maybe = available ? it : it.skip;

describe('cursor-agent ACP parameterized model picker (real process)', () => {
  maybe(
    'exposes reasoning effort as a first-class config option and applies an independent change live',
    async () => {
      const adapter = createAdapter();
      const workspaceCwd = resolveTrustedWorkspaceCwd();
      let connection: AcpLiveConnection | undefined;
      try {
        connection = (await adapter.openConnection({ agent: cursorAgent(), workspaceCwd })) as AcpLiveConnection;
        const discovery = adapter.toDiscoveryResult(connection);
        expect(discovery.ok).toBe(true);

        // With parameterizedModelPicker, `model` is a clean base id (no bracket params).
        const modelOption = discovery.configOptions.find((option) => (option.category ?? '') === 'model' || option.id === 'model');
        expect(modelOption).toBeDefined();
        expect(String(modelOption?.currentValue ?? '')).not.toMatch(/\[.*\]/);

        // Parameters are model-dependent, so first select a model known to expose reasoning effort.
        const claude = modelOption?.options?.find((item) => /claude-fable-5-1|claude-sonnet-5|claude-opus/.test(item.value));
        expect(claude).toBeDefined();
        const afterModel = await adapter.applyConfigOptionOnConnection(connection, { optionId: 'model', value: claude!.value, kind: 'config' });

        // The selected model now exposes `effort` / `reasoning_effort` as its own config option (low/medium/high/xhigh/max).
        const findEffortOption = (options: typeof discovery.configOptions) =>
          options.find((option) => option.id === 'reasoning_effort' || option.id === 'effort' || option.category === 'thought_level');
        const effort = findEffortOption(afterModel.configOptions);
        expect(effort).toBeDefined();
        expect((effort?.options ?? []).length).toBeGreaterThan(1);

        // Switching to a model with a different parameter set replaces the options (dynamic per model).
        const composer = modelOption?.options?.find((item) => /composer/.test(item.value));
        if (composer) {
          const afterComposer = await adapter.applyConfigOptionOnConnection(connection, { optionId: 'model', value: composer.value, kind: 'config' });
          expect(findEffortOption(afterComposer.configOptions)).toBeUndefined();
        }

        // Re-select the effort-bearing model and change effort independently.
        const afterModel2 = await adapter.applyConfigOptionOnConnection(connection, { optionId: 'model', value: claude!.value, kind: 'config' });
        const effort2 = findEffortOption(afterModel2.configOptions);
        const current = String(effort2?.currentValue ?? '');
        const target = effort2?.options?.find((item) => item.value !== current);
        expect(target).toBeDefined();

        const updated = await adapter.applyConfigOptionOnConnection(connection, { optionId: effort2!.id, value: target!.value, kind: 'config' });
        const updatedEffort = findEffortOption(updated.configOptions);
        // The real agent accepted the independent effort change and the refreshed discovery reflects it.
        expect(updatedEffort?.currentValue).toBe(target!.value);
      } finally {
        if (connection) await adapter.closeConnection(connection, { closeSession: true, killProcess: true });
      }
    },
    120_000,
  );
});
