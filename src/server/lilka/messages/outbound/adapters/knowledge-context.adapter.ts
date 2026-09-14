import { Injectable } from '@nestjs/common';
import { KnowledgeContextContract } from '../../domain/contracts/knowledge-context.contract';

@Injectable()
export class KnowledgeContextAdapter extends KnowledgeContextContract {
  async buildContext(): Promise<string> {
    return '';
  }

  override async prepareContext() {
    // Knowledge is accessed on demand via workspace tools (search_knowledge).
    return { context: '', citations: [] };
  }
}
