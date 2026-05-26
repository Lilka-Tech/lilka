import { beforeEach, describe, expect, mock, test } from 'bun:test';
import { EventEmitter } from 'node:events';
import { BadRequestException } from '@nestjs/common';
import { LspEntity } from '@/server/lilka/lsp/domain/entities/lsp.entity';
import type { LspAdapter as LspAdapterType } from '@/server/lilka/lsp/outbound/adapters/lsp.adapter';
import { JavascriptLspStrategyAdapter } from '@/server/lilka/lsp/outbound/adapters/strategies/javascript-lsp.strategy';
import { PythonLspStrategyAdapter } from '@/server/lilka/lsp/outbound/adapters/strategies/python-lsp.strategy';
import { RustLspStrategyAdapter } from '@/server/lilka/lsp/outbound/adapters/strategies/rust-lsp.strategy';
import { TypescriptLspStrategyAdapter } from '@/server/lilka/lsp/outbound/adapters/strategies/typescript-lsp.strategy';

class FakeProcess extends EventEmitter {
  readonly stdout = new EventEmitter();
  readonly stdin = {
    write: mock((_data: string) => true),
  };
  readonly kill = mock(() => true);
  readonly pid = 1234;
}

const processes: FakeProcess[] = [];
const spawnMock = mock((command: string, args: string[]) => {
  const proc = new FakeProcess();
  processes.push(proc);
  proc.emit('spawn', command, args);
  return proc;
});

mock.module('node:child_process', () => ({
  spawn: spawnMock,
}));

const { LspAdapter } = require('@/server/lilka/lsp/outbound/adapters/lsp.adapter') as {
  LspAdapter: new (
    typescriptStrategy: TypescriptLspStrategyAdapter,
    javascriptStrategy: JavascriptLspStrategyAdapter,
    pythonStrategy: PythonLspStrategyAdapter,
    rustStrategy: RustLspStrategyAdapter,
  ) => LspAdapterType;
};

function createAdapter() {
  return new LspAdapter(new TypescriptLspStrategyAdapter(), new JavascriptLspStrategyAdapter(), new PythonLspStrategyAdapter(), new RustLspStrategyAdapter());
}

describe('LspAdapter', () => {
  beforeEach(() => {
    processes.length = 0;
    spawnMock.mockClear();
  });

  test.each([
    ['typescript', 'typescript-language-server', ['--stdio']],
    ['javascript', 'typescript-language-server', ['--stdio']],
    ['python', 'pyright-langserver', ['--stdio']],
    ['rust', 'rust-analyzer', []],
  ])('subscribes to %s using its strategy', async (languageId, command, args) => {
    const abortController = new AbortController();
    const subscription = createAdapter().subscribeLsp(LspEntity.subscription('/tmp/project', languageId), abortController.signal);
    const next = subscription.next();

    abortController.abort();
    await next;

    expect(spawnMock).toHaveBeenCalledWith(command, args, expect.any(Object));
    expect(processes[0]?.stdin.write).toHaveBeenCalled();
    expect(processes[0]?.kill).toHaveBeenCalled();
  });

  test('does not fall back to TypeScript for unsupported languages', async () => {
    await expect(createAdapter().subscribeLsp(LspEntity.subscription('/tmp/project', 'go')).next()).rejects.toBeInstanceOf(BadRequestException);
  });
});
