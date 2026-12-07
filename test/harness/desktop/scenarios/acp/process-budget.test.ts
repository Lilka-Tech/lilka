import { expect, test } from 'bun:test';
import { AcpProcessManager } from '@/server/lilka/messages/outbound/adapters/acp-process-manager.adapter';

test('P01 actual fixture subprocess cap is global and ownership is retained until real close', async () => {
  if (!process.env.LILKA_HARNESS_RUN_ID) throw new Error('PRIVATE_HARNESS_REQUIRED');
  const manager = new AcpProcessManager({ info() {}, error() {} } as any);
  const agent = {
    id: 'fixture-process-budget',
    acpCommand: process.execPath,
    acpArgs: JSON.stringify(['--no-env-file', '-e', 'setInterval(()=>{},1000);setTimeout(()=>process.exit(0),8000)']),
  } as any;
  const children = [];
  try {
    for (let i = 0; i < AcpProcessManager.maxProcesses; i++) children.push(manager.spawn(agent));
    expect(AcpProcessManager.resourceSnapshot().active).toBe(8);
    expect(() => new AcpProcessManager({ info() {}, error() {} } as any).spawn(agent)).toThrow('ACP_PROCESS_CAPACITY');
  } finally {
    await Promise.all(children.map((child) => child.terminate!()));
  }
  await new Promise((resolve) => setTimeout(resolve, 10));
  expect(AcpProcessManager.resourceSnapshot().active).toBe(0);
  expect(children.every((child) => child.child.exitCode !== null || child.child.signalCode !== null)).toBe(true);
});
