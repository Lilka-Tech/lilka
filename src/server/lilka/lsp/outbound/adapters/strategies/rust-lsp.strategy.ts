import { Injectable } from '@nestjs/common';
import { LspContract } from '../../../domain/contracts/lsp.contract';
import { LspEntity } from '../../../domain/entities/lsp.entity';

@Injectable()
export class RustLspStrategyAdapter extends LspContract {
  async *subscribeLsp(input: LspEntity): AsyncGenerator<LspEntity, void, unknown> {
    if (input.languageId !== 'rust') return;

    yield this.createConfig(input);
  }

  private createConfig(input: LspEntity): LspEntity {
    return LspEntity.config(input.languageId, 'Rust Analyzer', 'rust-analyzer');
  }
}
