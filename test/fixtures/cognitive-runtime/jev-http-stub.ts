import type { Server } from 'bun';
import type { RuntimeStateSnapshot } from '@/server/lilka/cognitive-runtime/domain/types/decision.types';

type JevHttpQuestion = {
  type: 'choice' | 'noul';
  instructions: string;
  criteria: Record<string, string>;
};

type JevHttpRequest = {
  model: string;
  state: RuntimeStateSnapshot;
  questions: Record<string, JevHttpQuestion>;
};

export type JevStubOptions = {
  choose?: (id: string, question: JevHttpQuestion, request: JevHttpRequest) => string | undefined;
  confidence?: number;
  completeDistribution?: boolean;
  probabilityTrue?: (request: JevHttpRequest) => number;
  modelAdvisorCall?: boolean;
  modelAdvisorPreferredTool?: string;
  delayMs?: number;
  status?: number;
  malformed?: boolean;
  onRequest?: (request: JevHttpRequest) => void | Promise<void>;
  onModelRequest?: () => void;
  failFirstModelRequest?: boolean;
  failFirstDecisionRequest?: boolean;
};

/** The fixture evaluates every speculative question, including discarded branches. */
function answerJevQuestions(request: JevHttpRequest, options: JevStubOptions = {}) {
  return Object.fromEntries(
    Object.entries(request.questions).flatMap(([id, question]) => {
      if (question.type === 'noul') {
        const probability = options.probabilityTrue?.(request) ?? 1;
        return [
          [
            id,
            {
              type: 'noul',
              noul: probability,
              confidence: 1,
              probabilities: { false: 1 - probability, true: probability },
            },
          ],
        ];
      }
      const choice = options.choose?.(id, question, request) ?? Object.keys(question.criteria)[0];
      if (!choice) return [];
      const confidence = options.confidence ?? 0.99;
      return [
        [
          id,
          {
            choice,
            confidence,
            probabilities: options.completeDistribution
              ? Object.fromEntries(Object.keys(question.criteria).map((key) => [key, key === choice ? 1 : 0]))
              : { [choice]: confidence },
          },
        ],
      ];
    }),
  );
}

type LocalModelRequest = {
  model: string;
  stream?: boolean;
  messages: Array<{ role: string; content?: unknown; tool_calls?: unknown[] }>;
  tools?: Array<{
    type: string;
    function: { name: string; parameters: Record<string, unknown> };
  }>;
  tool_choice?: string | { type: string; function: { name: string } };
};

export type CognitiveHttpStub = {
  url: string;
  requests: JevHttpRequest[];
  modelRequests: LocalModelRequest[];
  authorizationHeaders: Array<string | null>;
  options: JevStubOptions;
  stop(): Promise<void>;
};

async function jevResponse(body: JevHttpRequest, options: JevStubOptions): Promise<Response> {
  await options.onRequest?.(body);
  if (options.delayMs) await Bun.sleep(options.delayMs);
  if (options.status && options.status !== 200) return new Response('fixture unavailable', { status: options.status });
  if (options.malformed) return Response.json({ answers: [] });
  return Response.json({
    model: body.model,
    answers: answerJevQuestions(body, options),
  });
}

function selectedModelTool(body: LocalModelRequest, options: JevStubOptions): string | undefined {
  if (typeof body.tool_choice === 'object') return body.tool_choice.function.name;
  if (body.tool_choice === 'none' || body.messages.some((message) => message.role === 'tool')) return undefined;
  if (options.modelAdvisorCall && options.modelAdvisorPreferredTool && body.tools?.some((tool) => tool.function.name === options.modelAdvisorPreferredTool))
    return options.modelAdvisorPreferredTool;
  return body.tools?.find((tool) => tool.function.name === 'record_status' || (options.modelAdvisorCall && tool.function.name.startsWith('ask_')))?.function
    .name;
}

function generatedArguments(body: LocalModelRequest, toolName: string): Record<string, unknown> {
  const properties = body.tools?.find((tool) => tool.function.name === toolName)?.function.parameters.properties as
    | Record<string, { const?: unknown; enum?: unknown[] }>
    | undefined;
  const supplied: Record<string, unknown> = {
    enabled: true,
    count: 2,
    note: 'Local model wrote this report.',
    question: 'Evaluate the supplied task and conclude if no action is needed.',
  };
  return Object.fromEntries(
    Object.entries(properties ?? {}).map(([name, schema]) => [name, 'const' in schema ? schema.const : (schema.enum?.[0] ?? supplied[name])]),
  );
}

function modelResponse(body: LocalModelRequest, sequence: number, options: JevStubOptions): Response {
  const toolName = selectedModelTool(body, options);
  const delta = toolName
    ? {
        tool_calls: [
          {
            index: 0,
            id: `local-tool-${sequence}`,
            type: 'function',
            function: {
              name: toolName,
              arguments: JSON.stringify(generatedArguments(body, toolName)),
            },
          },
        ],
      }
    : { content: 'Local model completed the task.' };
  if (!body.stream)
    return Response.json({
      id: `local-${sequence}`,
      object: 'chat.completion',
      model: body.model,
      choices: [{ index: 0, message: { role: 'assistant', ...delta }, finish_reason: toolName ? 'tool_calls' : 'stop' }],
      usage: { prompt_tokens: 8, completion_tokens: 4, total_tokens: 12 },
    });
  const chunk = (choices: unknown[], usage?: Record<string, number>) =>
    `data: ${JSON.stringify({ id: `local-${sequence}`, object: 'chat.completion.chunk', model: body.model, choices, usage })}\n\n`;
  const response =
    chunk([{ index: 0, delta, finish_reason: null }]) +
    chunk(
      [
        {
          index: 0,
          delta: {},
          finish_reason: toolName ? 'tool_calls' : 'stop',
        },
      ],
      { prompt_tokens: 8, completion_tokens: 4, total_tokens: 12 },
    ) +
    'data: [DONE]\n\n';
  return new Response(response, {
    headers: { 'content-type': 'text/event-stream' },
  });
}

/** Only loopback sockets and synthetic keys; this implements both wire protocols. */
export function startJevHttpStub(options: JevStubOptions = {}): CognitiveHttpStub {
  const requests: JevHttpRequest[] = [];
  const modelRequests: LocalModelRequest[] = [];
  const authorizationHeaders: Array<string | null> = [];
  const server: Server<undefined> = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(request) {
      const pathname = new URL(request.url).pathname;
      if (request.method !== 'POST') return new Response('method not allowed', { status: 405 });
      if (pathname === '/v1/systemone') {
        const body = (await request.json()) as JevHttpRequest;
        requests.push(body);
        authorizationHeaders.push(request.headers.get('authorization'));
        return jevResponse(body, options.failFirstDecisionRequest && requests.length === 1 ? { ...options, status: 503 } : options);
      }
      if (pathname === '/v1/chat/completions') {
        const body = (await request.json()) as LocalModelRequest;
        modelRequests.push(body);
        options.onModelRequest?.();
        if (options.failFirstModelRequest && modelRequests.length === 1) return new Response('configured primary unavailable', { status: 503 });
        return modelResponse(body, modelRequests.length, options);
      }
      return new Response('fixture route not found', { status: 404 });
    },
  });
  return {
    url: server.url.origin,
    requests,
    modelRequests,
    authorizationHeaders,
    options,
    stop: () => server.stop(true),
  };
}

/** Redirect only transport, never mock Jev's response/adapter. Block all accidental WAN calls. */
export function installLocalJevTransport(stub: CognitiveHttpStub): () => void {
  const nativeFetch = globalThis.fetch;
  globalThis.fetch = Object.assign(
    (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (url.href === 'https://api.typesafe.ai/v1/systemone') {
        return nativeFetch(`${stub.url}/v1/systemone`, init);
      }
      if (url.hostname === '127.0.0.1' || url.hostname === 'localhost' || url.hostname === '[::1]') return nativeFetch(input, init);
      throw new Error(`Offline fixture blocked external request: ${url.origin}`);
    },
    { preconnect: nativeFetch.preconnect },
  ) as typeof fetch;
  return () => {
    globalThis.fetch = nativeFetch;
  };
}
