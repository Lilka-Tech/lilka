import { LspEntity } from '../entities/lsp.entity';

export abstract class LspContract {
  abstract subscribeLsp(input: LspEntity, signal?: AbortSignal): AsyncGenerator<LspEntity, void, unknown>;
}
