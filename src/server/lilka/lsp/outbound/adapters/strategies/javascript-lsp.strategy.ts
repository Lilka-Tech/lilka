import { Injectable } from '@nestjs/common';
import { LspContract } from '../../../domain/contracts/lsp.contract';
import { LspEntity } from '../../../domain/entities/lsp.entity';

const JAVASCRIPT_LANGUAGE_IDS = new Set(['javascript', 'javascriptreact']);

@Injectable()
export class JavascriptLspStrategyAdapter extends LspContract {
  async *subscribeLsp(input: LspEntity): AsyncGenerator<LspEntity, void, unknown> {
    if (!JAVASCRIPT_LANGUAGE_IDS.has(input.languageId)) return;

    yield this.createConfig(input);
  }

  private createConfig(input: LspEntity): LspEntity {
    return LspEntity.config(input.languageId, 'JavaScript Language Server', 'typescript-language-server', ['--stdio'], {
      // biome-ignore lint/style/useNamingConvention: external env var name required by typescript-language-server
      TSS_LOG: '',
    });
  }
}
