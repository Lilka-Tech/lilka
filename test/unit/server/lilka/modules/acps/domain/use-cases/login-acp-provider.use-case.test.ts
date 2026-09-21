import { describe, expect, it, mock } from 'bun:test';

const { spawnSync } = require('node:child_process') as typeof import('node:child_process');

const spawnMock = mock(() => {
  const listeners = new Map<string, () => void>();
  queueMicrotask(() => listeners.get('spawn')?.());
  return {
    once: (event: string, listener: () => void) => listeners.set(event, listener),
    unref: mock(() => {}),
  };
});

mock.module('node:child_process', () => ({ spawn: spawnMock, spawnSync }));

const { LoginAcpProviderUseCase } = require('@/server/lilka/acps/domain/use-cases/login-acp-provider.use-case') as {
  LoginAcpProviderUseCase: new (logger: unknown, repository: unknown) => { execute: (id: string) => Promise<{ started: true }> };
};

describe('LoginAcpProviderUseCase', () => {
  it('starts the Cursor CLI login flow detached from the app', async () => {
    const useCase = new LoginAcpProviderUseCase(
      { info: () => {}, debug: () => {} },
      { findById: async () => ({ id: 'cursor-id', name: 'Cursor', command: '/tmp/cursor-agent', registryId: 'cursor', envData: { CURSOR_ENV: '1' } }) },
    );

    await expect(useCase.execute('cursor-id')).resolves.toEqual({ started: true });
    expect(spawnMock).toHaveBeenCalledWith(
      '/tmp/cursor-agent',
      ['login'],
      expect.objectContaining({ detached: true, stdio: 'ignore', env: expect.objectContaining({ CURSOR_ENV: '1' }) }),
    );
  });

  it('prepends install args so npx-based agents get the right login command', async () => {
    spawnMock.mockClear();
    const useCase = new LoginAcpProviderUseCase(
      { info: () => {}, debug: () => {} },
      {
        findById: async () => ({
          id: 'copilot-id',
          name: 'GitHub Copilot',
          command: 'npx',
          args: ['-y', '@github/copilot'],
          registryId: 'github-copilot-cli',
        }),
      },
    );

    await expect(useCase.execute('copilot-id')).resolves.toEqual({ started: true });
    expect(spawnMock).toHaveBeenCalledWith('npx', ['-y', '@github/copilot', 'login'], expect.objectContaining({ detached: true, stdio: 'ignore' }));
  });

  it('does not run login commands for providers without a supported external login flow', async () => {
    const useCase = new LoginAcpProviderUseCase(
      { info: () => {}, debug: () => {} },
      { findById: async () => ({ id: 'other-id', name: 'Outro', command: 'other', registryId: 'gemini' }) },
    );

    await expect(useCase.execute('other-id')).rejects.toThrow('não oferece login');
  });
});
