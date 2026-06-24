import { LspEntity } from '../entities/lsp.entity';

export interface LspSession {
  stream: AsyncGenerator<LspEntity, void, unknown>;
  send: (message: unknown) => void;
  close: () => void;
}

export abstract class LspContract {
  abstract subscribeLsp(input: LspEntity, signal?: AbortSignal): AsyncGenerator<LspEntity, void, unknown>;
}
