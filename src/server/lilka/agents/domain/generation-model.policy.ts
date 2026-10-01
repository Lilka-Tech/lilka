import { BadRequestException } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import { ModelEntity } from '@/server/lilka/models/domain/entities/model.entity';
import type { UUID } from '@/server/shared/types/uuid';
/** A generator is an optional content producer; it never becomes the decision engine. */
export async function assertGenerationModelSelectable(id: UUID | null | undefined, database?: DataSource): Promise<void> {
  if (id == null) return;
  if (!database) throw new BadRequestException('Generation model validation is unavailable');
  const model = await database.getRepository(ModelEntity).findOneBy({ id });
  if (!model) throw new BadRequestException('Generation model not found');
  if (model.interactionKind !== 'generative') throw new BadRequestException('The generation model must be a System 2 generative model');
}
