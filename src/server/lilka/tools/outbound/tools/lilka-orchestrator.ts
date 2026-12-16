import { Injectable, Optional } from '@nestjs/common';
import { ToolRegistryContract } from '../../domain/contracts/tool-registry.contract';
import { DecisionExplorationToolsProvider } from './system/exploration/decision-exploration.tools';

@Injectable()
export class LilkaToolsOrchestrator {
  constructor(
    @Optional() private readonly registry?: ToolRegistryContract,
    @Optional() private readonly decisionExplorationTools?: DecisionExplorationToolsProvider,
  ) {}

  registerAll(): void {
    if (!this.registry || !this.decisionExplorationTools) return;
    for (const [name, definition] of Object.entries(this.decisionExplorationTools.build())) {
      this.registry.register(name, definition);
    }
  }
}
