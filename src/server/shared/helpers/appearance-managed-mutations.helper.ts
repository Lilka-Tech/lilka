import { isDeepStrictEqual } from 'node:util';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { DataSource, DeepPartial, EntityTarget, FindOptionsWhere } from 'typeorm';
import type { UUID } from '@/server/shared/types/uuid';
import { runSerializedTransaction } from './sqlite-write-coordinator.helper';

type AppearanceIdentity = { id: UUID; name: string; marketplaceId: string | null; isActive: boolean };
type SaveIdentity = { id?: UUID | null; marketplaceId?: string | null; activate?: boolean; name: string };

export function saveManagedAppearance<T extends AppearanceIdentity>(
  dataSource: DataSource,
  entity: EntityTarget<T>,
  nativeNames: readonly string[],
  input: SaveIdentity,
  payload: DeepPartial<T>,
): Promise<T> {
  return runSerializedTransaction(dataSource, async (manager) => {
    const repository = manager.getRepository(entity);
    let resolvedPayload = payload;
    const name = input.name.trim();
    if (!name || name.length > 120) throw new BadRequestException('O nome deve conter entre 1 e 120 caracteres.');
    let existing = input.id ? await repository.findOneBy({ id: input.id } as FindOptionsWhere<T>) : null;
    if (input.id && !existing) throw new NotFoundException('Aparência não encontrada.');
    if (input.marketplaceId) {
      const marketplace = await repository.findOneBy({ marketplaceId: input.marketplaceId } as FindOptionsWhere<T>);
      if (existing && marketplace && existing.id !== marketplace.id) throw new ConflictException('A identidade do Marketplace pertence a outra aparência.');
      existing ??= marketplace;
    }
    if (nativeNames.includes(name) || (existing && nativeNames.includes(existing.name)))
      throw new ForbiddenException('Esta aparência é nativa. Crie uma cópia personalizada para editar; a identidade original é protegida.');
    const sameName = await repository.findOneBy({ name } as FindOptionsWhere<T>);
    // A locally authored appearance can be published and installed back into the
    // same workspace. Reconcile only identical, unlinked content: a name alone
    // must never authorize replacing a custom draft or another catalog item.
    if (!existing && !input.id && input.marketplaceId && sameName && !sameName.marketplaceId) {
      const sameContent = Object.entries(payload).every(
        ([key, value]) =>
          ['name', 'description', 'marketplaceId', 'isActive'].includes(key) ||
          isDeepStrictEqual((sameName as Record<string, unknown>)[key] ?? null, value ?? null),
      );
      if (sameContent) {
        existing = sameName;
        // Listing copy may differ from the author's private local description.
        // Attach identity without replacing that local metadata.
        resolvedPayload = { ...payload, description: (sameName as Record<string, unknown>).description } as DeepPartial<T>;
      }
    }
    if (sameName && sameName.id !== existing?.id) throw new ConflictException('Já existe uma aparência com esse nome.');
    if (input.activate)
      await repository
        .createQueryBuilder()
        .update()
        .set({ isActive: false } as never)
        .execute();
    // activate=false means save without selecting a new appearance. Editing
    // the current selection must not leave the application without one.
    return repository.save(
      repository.create({ ...existing, ...resolvedPayload, name, isActive: input.activate || existing?.isActive || false } as DeepPartial<T>),
    );
  });
}

export function deleteManagedAppearance<T extends AppearanceIdentity>(
  dataSource: DataSource,
  entity: EntityTarget<T>,
  nativeNames: readonly string[],
  id: UUID,
  options?: {
    expectedMarketplaceId?: string;
    artifactType?: 'theme' | 'iconTheme';
    // Injected by the caller so shared/ never imports a domain module's entity. When provided with
    // artifactType, the matching marketplace installation row is cleaned up in the same transaction.
    marketplaceInstallationEntity?: EntityTarget<{ id: UUID; catalogId: string | null; artifactType: string; projectScope: string }>;
  },
): Promise<T> {
  return runSerializedTransaction(dataSource, async (manager) => {
    const repository = manager.getRepository(entity);
    const current = await repository.findOneBy({ id } as FindOptionsWhere<T>);
    if (!current) throw new NotFoundException('Aparência não encontrada.');
    if (options?.expectedMarketplaceId && current.marketplaceId !== options.expectedMarketplaceId)
      throw new ConflictException('Marketplace appearance identity changed; refresh before removing.');
    if (nativeNames.includes(current.name)) throw new ForbiddenException('Esta aparência é nativa e não pode ser removida.');
    const fallback = current.isActive ? await repository.findOneBy({ name: nativeNames[0] } as FindOptionsWhere<T>) : null;
    if (current.isActive && !fallback) throw new ConflictException('A aparência padrão não está disponível. A seleção atual foi preservada.');
    await repository.delete(id);
    if (current.marketplaceId && options?.artifactType && options.marketplaceInstallationEntity)
      await manager
        .getRepository(options.marketplaceInstallationEntity)
        .delete({ catalogId: current.marketplaceId, artifactType: options.artifactType, projectScope: 'personal' } as FindOptionsWhere<{ id: UUID }>);
    if (fallback) await repository.update(fallback.id, { isActive: true } as never);
    return current;
  });
}
