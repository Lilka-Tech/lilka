import { describe, expect, it } from 'bun:test';
import { DataSource } from 'typeorm';
import { AppearanceIconEntity } from '@/server/lilka/appearance-icons/domain/entities/appearance-icon.entity';
import { AppearanceIconRepository } from '@/server/lilka/appearance-icons/domain/repositories/appearance-icon.repository';
import { SaveAppearanceIconUseCase } from '@/server/lilka/appearance-icons/domain/use-cases/save-appearance-icon.use-case';
import { AppearanceThemeEntity } from '@/server/lilka/appearance-themes/domain/entities/appearance-theme.entity';
import { AppearanceThemeRepository } from '@/server/lilka/appearance-themes/domain/repositories/appearance-theme.repository';
import { SaveAppearanceThemeUseCase } from '@/server/lilka/appearance-themes/domain/use-cases/save-appearance-theme.use-case';

const logger = { info() {} } as never;
describe('managed appearance atomicity and native identities', () => {
  for (const kind of ['theme', 'icon'] as const) {
    it(`${kind}: failure preserves active selection, native guard, collision and rollback of delete/fallback`, async () => {
      const entity = kind === 'theme' ? AppearanceThemeEntity : AppearanceIconEntity;
      const db = await new DataSource({ type: 'sqlite', database: ':memory:', entities: [entity], synchronize: true }).initialize();
      try {
        const rows = db.getRepository(entity as typeof AppearanceThemeEntity);
        const repository: any = kind === 'theme' ? new AppearanceThemeRepository(rows, db, logger) : new AppearanceIconRepository(rows as never, db, logger);
        const save: any = kind === 'theme' ? new SaveAppearanceThemeUseCase(repository, logger) : new SaveAppearanceIconUseCase(repository, logger);
        const defaults = kind === 'theme' ? { tokens: {} } : { definition: {}, assets: {} };
        const native = await rows.save(rows.create({ ...defaults, name: entity.DEFAULT_NAME, isActive: true } as never));
        const seedActive = async () => (await rows.find({ where: { isActive: true } })).map((x) => x.id);
        await expect(save.execute({ ...defaults, id: crypto.randomUUID(), name: 'Missing', activate: true })).rejects.toThrow('não encontrada');
        expect(await seedActive()).toEqual([native.id]);
        await expect(save.execute({ ...defaults, id: native.id, name: 'Renamed native' })).rejects.toThrow('nativa');
        await expect(save.execute({ ...defaults, name: entity.DEFAULT_NAME })).rejects.toThrow('nativa');
        const first = await save.execute({ ...defaults, name: 'Custom one', activate: true });
        const second = await save.execute({ ...defaults, name: 'Custom two', activate: false });
        await save.execute({ ...defaults, id: first.id, name: 'Renamed custom', activate: false });
        expect(await seedActive()).toEqual([first.id]);
        await expect(save.execute({ ...defaults, id: first.id, name: second.name, activate: true })).rejects.toThrow('Já existe');
        expect((await rows.findOneByOrFail({ id: first.id })).name).toBe('Renamed custom');
        expect(await seedActive()).toEqual([first.id]);
        const table = rows.metadata.tableName;
        await db.query(
          `CREATE TRIGGER owned_save_failure BEFORE UPDATE ON "${table}" WHEN NEW.id = '${second.id}' BEGIN SELECT RAISE(ABORT, 'owned save failure'); END`,
        );
        await expect(save.execute({ ...defaults, id: second.id, name: second.name, activate: true })).rejects.toThrow('owned save failure');
        expect(await seedActive()).toEqual([first.id]);
        await db.query('DROP TRIGGER owned_save_failure');
        const remove = (id: string) => (kind === 'theme' ? repository.deleteManagedAppearanceTheme(id) : repository.deleteManagedAppearanceIcon(id));
        await expect(remove(native.id)).rejects.toThrow('nativa');
        await db.query(
          `CREATE TRIGGER owned_fallback_failure BEFORE UPDATE ON "${table}" WHEN NEW.id = '${native.id}' AND NEW.isActive = 1 BEGIN SELECT RAISE(ABORT, 'owned fallback failure'); END`,
        );
        await expect(remove(first.id)).rejects.toThrow('owned fallback failure');
        expect(await rows.findOneBy({ id: first.id })).not.toBeNull();
        expect(await seedActive()).toEqual([first.id]);
        await db.query('DROP TRIGGER owned_fallback_failure');
        await remove(first.id);
        expect(await rows.findOneBy({ id: first.id })).toBeNull();
        expect(await seedActive()).toEqual([native.id]);
        expect(await rows.findOneBy({ id: second.id })).not.toBeNull();
      } finally {
        await db.destroy();
      }
    });
  }
});
