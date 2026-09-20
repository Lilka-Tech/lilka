import { describe, expect, it } from 'bun:test';
import { homedir } from 'node:os';
import { AcpProcessManager, resolveAcpSpawnCwd } from '@/server/lilka/messages/outbound/adapters/acp-process-manager.adapter';
import { withCognitivePolicy, withConfiguredInvocation } from '@/server/shared/modules/ai/cognitive-execution-policy';
import { withoutSystem2 } from '@/server/shared/modules/ai/system2-execution-policy';
import { CognitivePolicySchema } from '@/server/shared/types/cognitive-policy';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('AcpProcessManager', () => {
  it('guards actual spawn against unconfigured, denied and closed-only execution scopes', async () => {
    const engine = { kind: 'acp', id: '00000000-0000-4000-8000-000000000001' } as const;
    const policy = CognitivePolicySchema.parse({ version: 1, controller: 'generative', routes: { loop: { engines: [engine] } } });
    const manager = new AcpProcessManager(createPinoLoggerMock() as never);
    const agent = {
      id: 'agent',
      acpCommand: process.execPath,
      acpArgs: JSON.stringify(['-e', 'setInterval(() => {}, 1000)']),
      cognitivePolicy: policy,
    } as never;
    expect(() => manager.spawn(agent)).toThrow('unconfigured_invocation');
    expect(() => withCognitivePolicy(policy, () => manager.spawn(agent))).toThrow('unconfigured_invocation');
    expect(() => withoutSystem2(() => withCognitivePolicy(policy, () => withConfiguredInvocation(engine, 'loop', () => manager.spawn(agent))))).toThrow(
      'SYSTEM_1_ONLY_UNSUPPORTED',
    );
    const denied = CognitivePolicySchema.parse({ version: 1, controller: 'generative', deniedEngines: [engine] });
    expect(() => withCognitivePolicy(denied, () => withConfiguredInvocation(engine, 'loop', () => manager.spawn(agent)))).toThrow('engine_denied');
    const child = withCognitivePolicy(policy, () => withConfiguredInvocation(engine, 'loop', () => manager.spawn(agent)));
    child.kill();
    await new Promise<void>((resolve) => child.child.once('exit', () => resolve()));
    expect(child.child.killed).toBe(true);
  });
  it('spawns every ACP provider from a neutral cwd', () => {
    expect(resolveAcpSpawnCwd('npx')).toBe(homedir());
    expect(resolveAcpSpawnCwd('/Users/me/.lilka/acp/opencode/opencode')).toBe(homedir());
    expect(resolveAcpSpawnCwd('kiro-cli')).toBe(homedir());
  });

  it('kills the spawned ACP process when its execution is aborted', async () => {
    const abortController = new AbortController();
    const manager = new AcpProcessManager(createPinoLoggerMock() as any);
    const acpProcess = manager.spawn({ id: 'agent-1', acpCommand: globalThis.process.execPath, acpArgs: null, acpEnv: null } as any, abortController.signal, {
      args: JSON.stringify(['-e', 'setInterval(() => {}, 1000)']),
    });

    abortController.abort();

    expect(acpProcess.child.killed).toBe(true);
    await new Promise<void>((resolve) => acpProcess.child.once('exit', () => resolve()));
    expect(acpProcess.child.exitCode !== null || acpProcess.child.signalCode === 'SIGTERM').toBe(true);
  });

  it('throws synchronously when the ACP binary cannot be launched, so callers can retry', () => {
    const manager = new AcpProcessManager(createPinoLoggerMock() as any);
    expect(() => manager.spawn({ id: 'agent-2', acpCommand: '/nonexistent/acp-binary-xyz', acpArgs: null, acpEnv: null } as any)).toThrow(/failed to spawn/i);
  });
});
