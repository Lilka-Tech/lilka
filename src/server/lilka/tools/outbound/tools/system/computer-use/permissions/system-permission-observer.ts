import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { resolveLilkaDataDirectory } from '@/server/shared/helpers/lilka-data-directory';
import { type SystemPermissionSnapshot, SystemPermissionSnapshotSchema } from '@/server/shared/schemas/system-permission-status';

export async function readObservedSystemPermissions(): Promise<SystemPermissionSnapshot> {
  try {
    const config = JSON.parse(await readFile(join(resolveLilkaDataDirectory(), 'system-permission-bridge.json'), 'utf8'));
    // A local config must never turn this read-only probe into an external request.
    if (config.host !== '127.0.0.1' || !Number.isInteger(config.port) || config.port < 1 || config.port > 65535 || !/^[a-f0-9]{64}$/.test(config.token))
      throw new Error('Invalid bridge');
    const response = await fetch(`http://127.0.0.1:${config.port}/permissions`, {
      headers: { 'x-lilka-permission-token': config.token },
      signal: AbortSignal.timeout(2000),
      redirect: 'error',
    });
    if (!response.ok) throw new Error('Bridge unavailable');
    return SystemPermissionSnapshotSchema.parse(await response.json());
  } catch {
    return {
      observedAt: new Date().toISOString(),
      source: 'unavailable',
      reason: 'bridge-unavailable',
      capabilities: { accessibility: 'unknown', 'screen-recording': 'unknown' },
    };
  }
}
