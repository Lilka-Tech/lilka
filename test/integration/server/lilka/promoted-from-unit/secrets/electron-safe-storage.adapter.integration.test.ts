import 'reflect-metadata';
import { expect, test } from 'bun:test';
import { Test, type TestingModule } from '@nestjs/testing';
import { ElectronSafeStorageAdapter } from '@/server/lilka/secrets/outbound/adapters/electron-safe-storage.adapter';

test('desktop server boots without Electron safeStorage and refuses plaintext encryption', async () => {
  // The packaged server emits Object for this structural optional constructor type.
  const previousMetadata = Reflect.getOwnMetadata('design:paramtypes', ElectronSafeStorageAdapter);
  let module: TestingModule | undefined;
  try {
    Reflect.defineMetadata('design:paramtypes', [Object], ElectronSafeStorageAdapter);
    module = await Test.createTestingModule({ providers: [ElectronSafeStorageAdapter] }).compile();
    const adapter = module.get(ElectronSafeStorageAdapter);
    expect(adapter.isEncryptionAvailable()).toBe(false);
    expect(() => adapter.encryptString('synthetic private value')).toThrow('safeStorage is unavailable');
  } finally {
    await module?.close();
    if (previousMetadata === undefined) Reflect.deleteMetadata('design:paramtypes', ElectronSafeStorageAdapter);
    else Reflect.defineMetadata('design:paramtypes', previousMetadata, ElectronSafeStorageAdapter);
  }
});

test('an explicitly supplied Electron safeStorage still encrypts and decrypts the same value', () => {
  const adapter = new ElectronSafeStorageAdapter({
    isEncryptionAvailable: () => true,
    encryptString: (text) => Buffer.from(`encrypted:${text}`),
    decryptString: (buffer) => buffer.toString().replace(/^encrypted:/, ''),
  });
  expect(adapter.isEncryptionAvailable()).toBe(true);
  const encrypted = adapter.encryptString('synthetic private value');
  expect(encrypted).not.toContain('synthetic private value');
  expect(adapter.decryptString(encrypted)).toBe('synthetic private value');
});

test('a Bun backend ignores a resolvable Electron package without loading its safeStorage', () => {
  const adapterUrl = new URL('../../../../../../src/server/lilka/secrets/outbound/adapters/electron-safe-storage.adapter.ts', import.meta.url).href;
  const source = `
    import { mock } from 'bun:test';
    mock.module('electron', () => ({ safeStorage: { isEncryptionAvailable: () => true } }));
    const { ElectronSafeStorageAdapter } = await import(${JSON.stringify(adapterUrl)});
    if (process.versions.electron) throw new Error('Expected a plain Bun backend');
    const adapter = new ElectronSafeStorageAdapter();
    console.log(JSON.stringify({ available: adapter.isEncryptionAvailable() }));
  `;
  const result = Bun.spawnSync([process.execPath, '-e', source], { stdout: 'pipe', stderr: 'pipe' });
  expect(result.exitCode).toBe(0);
  expect(JSON.parse(result.stdout.toString().trim())).toEqual({ available: false });
});
