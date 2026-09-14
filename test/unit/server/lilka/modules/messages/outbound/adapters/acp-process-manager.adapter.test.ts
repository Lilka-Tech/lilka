import { describe, expect, it } from 'bun:test';
import { AcpProcessManager, resolveAcpSpawnCwd } from '@/server/lilka/messages/outbound/adapters/acp-process-manager.adapter';
import { homedir } from 'node:os';
import { createPinoLoggerMock } from '../../../../../../../utils/logger.mock';

describe('AcpProcessManager', () => {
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
