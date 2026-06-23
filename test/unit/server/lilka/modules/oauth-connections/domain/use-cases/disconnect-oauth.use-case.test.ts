import { describe, expect, it, mock } from 'bun:test';
import { DisconnectOAuthUseCase } from '@/server/lilka/oauth-connections/domain/use-cases/disconnect-oauth.use-case';

describe('DisconnectOAuthUseCase', () => {
  it('calls repo.delete with the connection id', async () => {
    const deleteMock = mock(() => Promise.resolve());
    const repo = { delete: deleteMock } as any;
    const useCase = new DisconnectOAuthUseCase(repo);

    await useCase.execute('conn-123');

    expect(deleteMock).toHaveBeenCalledWith('conn-123');
  });
});
