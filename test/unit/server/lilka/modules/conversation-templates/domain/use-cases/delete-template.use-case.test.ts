import { describe, expect, it, mock } from 'bun:test';
import { NotFoundException } from '@nestjs/common';
import { DeleteTemplateUseCase } from '@/server/lilka/conversation-templates/domain/use-cases/delete-template.use-case';

describe('DeleteTemplateUseCase', () => {
  it('deletes the template when it exists', async () => {
    const findByIdMock = mock(() => Promise.resolve({ id: 'tpl-1' }));
    const deleteMock = mock(() => Promise.resolve());
    const repository = { findById: findByIdMock, delete: deleteMock } as any;
    const useCase = new DeleteTemplateUseCase(repository);

    await useCase.execute('tpl-1');

    expect(findByIdMock).toHaveBeenCalledWith('tpl-1');
    expect(deleteMock).toHaveBeenCalledWith('tpl-1');
  });

  it('throws NotFoundException when template does not exist', async () => {
    const repository = { findById: mock(() => Promise.resolve(null)), delete: mock() } as any;
    const useCase = new DeleteTemplateUseCase(repository);

    await expect(useCase.execute('not-found')).rejects.toBeInstanceOf(NotFoundException);
  });
});
