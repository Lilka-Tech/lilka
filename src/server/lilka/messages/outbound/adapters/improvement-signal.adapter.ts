import { Injectable } from '@nestjs/common';
import { CreateImprovementSignalUseCase } from '@/server/lilka/improvements/domain/use-cases/create-improvement-signal.use-case';
import { ImprovementSignalContract, type ImprovementSignalInput } from '../../domain/contracts/improvement-signal.contract';

@Injectable()
export class ImprovementSignalAdapter implements ImprovementSignalContract {
  constructor(private readonly createImprovementSignalUseCase: CreateImprovementSignalUseCase) {}

  async create(input: ImprovementSignalInput): Promise<void> {
    await this.createImprovementSignalUseCase.execute(input);
  }
}
