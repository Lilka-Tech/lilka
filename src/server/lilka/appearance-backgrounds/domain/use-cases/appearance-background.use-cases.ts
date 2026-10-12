import { BadRequestException, Injectable } from '@nestjs/common';
import type { UUID } from '@/server/shared/types/uuid';
import type { AppearanceBackgroundEntity } from '../entities/appearance-background.entity';
import { AppearanceBackgroundRepository } from '../repositories/appearance-background.repository';

@Injectable()
export class QueryAppearanceBackgroundsUseCase {
  constructor(private readonly repository: AppearanceBackgroundRepository) {}
  execute() {
    return this.repository.list().then((items) => items.filter((item) => item.isBuiltin));
  }
}

@Injectable()
export class QueryActiveAppearanceBackgroundUseCase {
  constructor(private readonly repository: AppearanceBackgroundRepository) {}
  execute() {
    return this.repository.findActive();
  }
}

@Injectable()
export class ActivateAppearanceBackgroundUseCase {
  constructor(private readonly repository: AppearanceBackgroundRepository) {}
  execute(id: UUID) {
    return this.repository.activate(id);
  }
}

export type SaveBackgroundInput = Pick<AppearanceBackgroundEntity, 'name' | 'definition'> & {
  id?: UUID | null;
  description?: string | null;
  preview?: Record<string, unknown> | null;
};

@Injectable()
export class SaveAppearanceBackgroundUseCase {
  constructor(private readonly repository: AppearanceBackgroundRepository) {}

  async execute(input: SaveBackgroundInput) {
    const payload = {
      name: input.name.trim(),
      description: input.description?.trim() || null,
      definition: input.definition,
      preview: input.preview ?? null,
    };
    if (!input.id) return this.repository.create({ ...payload, marketplaceId: null, isBuiltin: false, isActive: false });
    const existing = await this.repository.findById(input.id);
    if (existing.isBuiltin) throw new BadRequestException('Builtin appearance backgrounds cannot be edited');
    return this.repository.update(input.id, payload);
  }
}

@Injectable()
export class DeleteAppearanceBackgroundUseCase {
  constructor(private readonly repository: AppearanceBackgroundRepository) {}

  async execute(id: UUID) {
    const existing = await this.repository.findById(id);
    if (existing.isBuiltin) throw new BadRequestException('Builtin appearance backgrounds cannot be deleted');
    if (existing.isActive) throw new BadRequestException('Active appearance background cannot be deleted');
    await this.repository.delete(id);
  }
}
