import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ModelEntity } from '../entities/model.entity';
import { type ModelCreatePayload, ModelsRepository } from '../repositories/models.repository';

@Injectable()
export class CreateModelUseCase {
  constructor(
    @InjectPinoLogger(CreateModelUseCase.name)
    private readonly logger: PinoLogger,
    private readonly modelsRepository: ModelsRepository,
  ) {}

  async execute(initialData: ModelCreatePayload): Promise<ModelEntity> {
    let data: ModelCreatePayload = initialData;

    if (!data.name?.trim()) throw new BadRequestException('O nome do modelo não pode ficar vazio.');
    data = { ...data, name: data.name.trim() };

    this.logger.info(`Creating model with name ${data.name}`);

    const model = await this.modelsRepository.create(data);

    this.logger.info(`Model ${model.id} created`);

    return model;
  }
}
