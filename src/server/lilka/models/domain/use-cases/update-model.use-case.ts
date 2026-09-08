import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ModelEntity } from '../entities/model.entity';
import { ModelsRepository, type ModelUpdatePayload } from '../repositories/models.repository';

@Injectable()
export class UpdateModelUseCase {
  constructor(
    @InjectPinoLogger(UpdateModelUseCase.name)
    private readonly logger: PinoLogger,
    private readonly modelsRepository: ModelsRepository,
  ) {}

  async execute(id: string, initialData: ModelUpdatePayload): Promise<ModelEntity | null> {
    let data: ModelUpdatePayload = initialData;

    if (data.name !== undefined) {
      if (!data.name.trim()) throw new BadRequestException('O nome do modelo não pode ficar vazio.');
      data = { ...data, name: data.name.trim() };
    }

    this.logger.info(`Updating model with id ${id}`);

    await this.modelsRepository.update(id, data);
    const model = await this.modelsRepository.findById(id);

    this.logger.info(`Model with id ${id} updated`);

    return model;
  }
}
