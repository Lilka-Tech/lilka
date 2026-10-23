import { describe, expect, it, spyOn } from 'bun:test';
import { homedir } from 'node:os';
import { AcpProcessManager, resolveAcpSpawnCwd } from '@/server/lilka/messages/outbound/adapters/acp-process-manager.adapter';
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

  it('keeps a warm process alive after setup transfers cancellation ownership', async () => {
    const controller = new AbortController();
    const manager = new AcpProcessManager(createPinoLoggerMock() as any);
    const acpProcess = manager.spawn({ id: 'warm', acpCommand: process.execPath } as any, controller.signal, {
      args: JSON.stringify(['-e', 'setInterval(() => {}, 1000)']),
    });
    try {
      acpProcess.detachAbortSignal?.();
      controller.abort();
      expect(acpProcess.child.killed).toBe(false);
    } finally {
      const exited = new Promise<void>((resolve) => acpProcess.child.once('exit', () => resolve()));
      acpProcess.kill();
      await exited;
    }
  });

  it('confirms a cooperative process exit and shares concurrent termination requests', async () => {
    const manager = new AcpProcessManager(createPinoLoggerMock() as any);
    const processHandle = manager.spawn({ id: 'cooperative', acpCommand: process.execPath } as any, undefined, {
      args: JSON.stringify(['--no-env-file', '-e', "console.log('ready');setInterval(()=>{},1000)"]),
    });
    try {
      await new Promise<void>((resolve) => processHandle.stdout.once('data', () => resolve()));
      const termination = processHandle.terminate!();
      expect(processHandle.terminate!()).toBe(termination);
      await termination;
      expect(processHandle.child.exitCode !== null || processHandle.child.signalCode !== null).toBe(true);
      expect(() => process.kill(processHandle.child.pid!, 0)).toThrow();
    } finally {
      await processHandle.terminate!();
    }
  });

  it('escalates a SIGTERM-ignoring direct child and keeps the legacy synchronous kill API safe', async () => {
    const logger = createPinoLoggerMock() as any;
    const manager = new AcpProcessManager(logger);
    const processHandle = manager.spawn({ id: 'resistant', acpCommand: process.execPath } as any, undefined, {
      args: JSON.stringify(['--no-env-file', '-e', "process.on('SIGTERM',()=>{});console.log('ready');setInterval(()=>{},1000)"]),
    });
    try {
      await new Promise<void>((resolve) => processHandle.stdout.once('data', () => resolve()));
      expect(processHandle.kill()).toBeUndefined();
      expect(processHandle.child.killed).toBe(true);
      await processHandle.terminate!();
      expect(processHandle.child.signalCode).toBe('SIGKILL');
      expect(() => process.kill(processHandle.child.pid!, 0)).toThrow();
    } finally {
      await processHandle.terminate!();
    }
  });

  it('retains a failed termination for a later explicit retry instead of treating signal failure as exit', async () => {
    const manager = new AcpProcessManager(createPinoLoggerMock() as any);
    const processHandle = manager.spawn({ id: 'retry', acpCommand: process.execPath } as any, undefined, {
      args: JSON.stringify(['--no-env-file', '-e', "console.log('ready');setInterval(()=>{},1000)"]),
    });
    let killSpy: ReturnType<typeof spyOn> | undefined;
    try {
      await new Promise<void>((resolve) => processHandle.stdout.once('data', () => resolve()));
      killSpy = spyOn(processHandle.child, 'kill').mockImplementation(() => {
        throw Object.assign(new Error('synthetic signal failure'), { code: 'EPERM' });
      });
      await expect(processHandle.terminate!()).rejects.toThrow('synthetic signal failure');
      expect(process.kill(processHandle.child.pid!, 0)).toBe(true);
      killSpy.mockRestore();
      await processHandle.terminate!();
      expect(() => process.kill(processHandle.child.pid!, 0)).toThrow();
    } finally {
      killSpy?.mockRestore();
      await processHandle.terminate!();
    }
  });
});
