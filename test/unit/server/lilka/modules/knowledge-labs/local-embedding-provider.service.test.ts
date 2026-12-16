import { afterEach, describe, expect, it } from 'bun:test';
import { LocalEmbeddingProviderService } from '@/server/lilka/knowledge-labs/domain/services/local-embedding-provider.service';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('LocalEmbeddingProviderService', () => {
  it('embeds via Ollama /api/embed using catalog embedding model and normalizes trailing /v1 on Ollama baseUrl', async () => {
    let capturedUrl = '';
    let capturedBody = '';
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(input);
      capturedBody = String(init?.body ?? '');
      return new Response(JSON.stringify({ embeddings: [[0.1, 0.2, 0.3]] }), {
        status: 200,
      });
    }) as typeof fetch;

    const fakeDataSource = {
      getRepository: () => ({
        findOne: async () => ({
          id: 'model-embed-ollama',
          name: 'mxbai-embed-large',
          interactionKind: 'embedding',
          provider: {
            id: 'prov-ollama',
            name: 'ollama',
            baseUrl: 'http://127.0.0.1:11434/v1',
          },
        }),
      }),
    };

    const service = new LocalEmbeddingProviderService(
      {
        findFirstWithPreferences: async () => ({
          embeddingModelId: 'model-embed-ollama',
          embeddingCredentialId: null,
        }),
      } as never,
      undefined,
      fakeDataSource as never,
    );

    const test = await service.testConnection();
    expect(test.available).toBe(true);
    expect(test.backend).toBe('ollama');
    expect(test.dimension).toBe(3);
    expect(test.model).toBe('mxbai-embed-large');
    expect(capturedUrl).toBe('http://127.0.0.1:11434/api/embed');
    expect(JSON.parse(capturedBody)).toEqual({
      model: 'mxbai-embed-large',
      input: ['health check'],
    });
    expect(await service.activeModelKey()).toBe('ollama:mxbai-embed-large');
  });

  it('embeds via OpenAI-compatible catalog provider /embeddings with bearer auth and index ordering', async () => {
    let capturedUrl = '';
    let capturedAuth = '';
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(input);
      const headers = new Headers(init?.headers);
      capturedAuth = headers.get('Authorization') ?? '';
      return new Response(
        JSON.stringify({
          data: [
            { index: 1, embedding: [0.4, 0.5] },
            { index: 0, embedding: [0.1, 0.2] },
          ],
        }),
        { status: 200 },
      );
    }) as typeof fetch;

    const fakeDataSource = {
      getRepository: () => ({
        findOne: async () => ({
          id: 'model-embed-openai',
          name: 'text-embedding-3-small',
          interactionKind: 'embedding',
          provider: {
            id: 'prov-openai',
            name: 'openai',
            baseUrl: 'https://api.openai.com/v1',
          },
        }),
      }),
    };

    const service = new LocalEmbeddingProviderService(
      {
        findFirstWithPreferences: async () => ({
          embeddingModelId: 'model-embed-openai',
          embeddingCredentialId: null,
        }),
      } as never,
      {
        findById: async () => ({
          id: 'prov-openai',
          baseUrl: 'https://api.openai.com/v1',
          apiKey: 'sk-test-embed',
          configurationRequired: false,
          credentials: [],
          authFields: [],
        }),
      } as never,
      fakeDataSource as never,
    );

    const vectors = await service.embedMany(['first', 'second']);
    expect(capturedUrl).toBe('https://api.openai.com/v1/embeddings');
    expect(capturedAuth).toBe('Bearer sk-test-embed');
    expect(vectors).toEqual([
      [0.1, 0.2],
      [0.4, 0.5],
    ]);
    expect(await service.activeModelKey()).toBe('openai:prov-openai:text-embedding-3-small');
  });

  it('degrades gracefully when no embedding model is selected', async () => {
    const service = new LocalEmbeddingProviderService(
      {
        findFirstWithPreferences: async () => ({
          embeddingModelId: null,
          embeddingCredentialId: null,
        }),
      } as never,
      undefined,
      undefined,
    );
    expect(await service.embedMany(['hello'])).toBeNull();
    expect(await service.activeModelKey()).toBe('');
  });
});
