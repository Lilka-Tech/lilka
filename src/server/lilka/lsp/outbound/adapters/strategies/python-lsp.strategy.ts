import { Injectable } from '@nestjs/common';
import { LspContract } from '../../../domain/contracts/lsp.contract';
import { LspEntity } from '../../../domain/entities/lsp.entity';

@Injectable()
export class PythonLspStrategyAdapter extends LspContract {
  async *subscribeLsp(input: LspEntity): AsyncGenerator<LspEntity, void, unknown> {
    if (input.languageId !== 'python') return;

    yield this.createConfig(input);
  }

  private createConfig(input: LspEntity): LspEntity {
    return LspEntity.config(input.languageId, 'Pyright Language Server', 'pyright-langserver', ['--stdio']);
  }
}
