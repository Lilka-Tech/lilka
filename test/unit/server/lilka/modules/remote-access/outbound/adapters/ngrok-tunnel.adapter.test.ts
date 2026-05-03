import { describe, expect, it } from 'bun:test';
import { EventEmitter } from 'node:events';
import { RemoteAccessSettingsEntity } from '@/server/lilka/remote-access/domain/entities/remote-access-settings.entity';
import { NgrokTunnelAdapter } from '@/server/lilka/remote-access/outbound/adapters/ngrok-tunnel.adapter';

describe('NgrokTunnelAdapter', () => {
  it('parses ngrok public URLs from process output', () => {
    const adapter = new NgrokTunnelAdapter();
    expect(adapter.extractPublicUrl('started url=https://abc.ngrok-free.app')).toBe('https://abc.ngrok-free.app');
  });

  it('starts and stops a fake ngrok process', async () => {
    const fakeProcess = new EventEmitter() as any;
    fakeProcess.stdout = new EventEmitter();
    fakeProcess.stderr = new EventEmitter();
    fakeProcess.kill = () => fakeProcess.emit('exit');

    const spawnProcess = () => {
      setTimeout(() => fakeProcess.stdout.emit('data', 'url=https://local.ngrok-free.app'), 0);
      return fakeProcess;
    };

    const adapter = new NgrokTunnelAdapter();
    adapter.setSpawnProcessForTest(spawnProcess as any);
    const settings = new RemoteAccessSettingsEntity();
    settings.localPort = 3000;

    const started = await adapter.start(settings);
    expect(started.running).toBe(true);
    expect(started.publicUrl).toBe('https://local.ngrok-free.app');

    const stopped = await adapter.stop();
    expect(stopped.running).toBe(false);
  });
});
