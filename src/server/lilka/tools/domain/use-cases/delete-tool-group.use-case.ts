import { Injectable } from '@nestjs/common';
import { ToolRepository } from '../repositories/tool.repository';

@Injectable()
export class DeleteToolGroupUseCase {
  constructor(private readonly toolsRepository: ToolRepository) {}

  async execute(id: string): Promise<void> {
    await this.toolsRepository.deleteGroup(id);
  }
}
