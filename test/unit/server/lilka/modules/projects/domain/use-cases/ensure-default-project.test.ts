import { expect, mock, test } from 'bun:test';
import { homedir } from 'node:os';
import { EnsureDefaultProjectUseCase } from '@/server/lilka/projects/domain/use-cases/ensure-default-project.use-case';

test('only exact home project description is migrated and custom identity remains unchanged', async () => {
  const home = { id: 'home', name: 'Meu nome 🧪', description: `Projeto padrão — ${homedir()}`, localFolderPath: homedir() };
  const update = mock(async () => {});
  const service = new EnsureDefaultProjectUseCase({ info() {} } as never, { clearAllEmojis: async () => {}, findAll: async () => [home], update } as never);
  expect((await service.execute()).description).toBe(`Default project — ${homedir()}`);
  expect(home.name).toBe('Meu nome 🧪');
  expect(update).toHaveBeenCalledTimes(1);
  await service.execute();
  expect(update).toHaveBeenCalledTimes(1);
  home.description = 'Minha descrição';
  expect((await service.execute()).description).toBe('Minha descrição');
  expect(update).toHaveBeenCalledTimes(1);
});
