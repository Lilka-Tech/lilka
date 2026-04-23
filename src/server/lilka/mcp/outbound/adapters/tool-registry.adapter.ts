import { Injectable } from '@nestjs/common';
import { ToolRegistryContract as ToolsModuleToolRegistryContract } from '@/server/lilka/tools/domain/contracts/tool-registry.contract';
import { ToolRegistryContract } from '../../domain/contracts/tool-registry.contract';
import type { ToolDefinition } from '../../domain/types/tool-definition.type';

@Injectable()
export class ToolRegistryAdapter implements ToolRegistryContract {
  constructor(private readonly toolsRegistry: ToolsModuleToolRegistryContract) {}

  register(name: string, definition: ToolDefinition): void {
    this.toolsRegistry.register(name, definition);
  }

  unregister(name: string): void {
    this.toolsRegistry.unregister(name);
  }
}
