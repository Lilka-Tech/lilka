// Only external inference is deterministic. Lilka owns execution, persistence,
// serialization, filesystem synchronization and every assertion in this suite.
const heldRequests = new Set<string>();
Bun.serve({
  port: 4000,
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname.endsWith('/models')) return Response.json({ object: 'list', data: [{ id: 'sharing-model', object: 'model' }] });
    if (url.pathname === '/health') return new Response('ok');
    if (url.pathname === '/held-requests') return Response.json([...heldRequests]);
    const body = (await request.json()) as {
      stream?: boolean;
      messages?: Array<{ role: string; content: unknown }>;
      tools?: Array<{ function: { name: string } }>;
    };
    const prompt = body.messages?.findLast((message) => message.role === 'user')?.content;
    const promptText = typeof prompt === 'string' ? prompt : Array.isArray(prompt) ? prompt.map((part) => part.text ?? '').join('') : JSON.stringify(prompt);
    const content = `Sharing response: ${promptText}`;
    if (promptText?.includes('CRASH_DURING_INFERENCE')) {
      heldRequests.add(promptText);
      // A bounded external dependency stall gives the test an observable
      // in-flight operation to kill, never a delay for synchronization.
      await Bun.sleep(10_000);
      heldRequests.delete(promptText);
    }
    const base = { id: crypto.randomUUID(), created: Math.floor(Date.now() / 1000), model: 'sharing-model' };
    console.log(JSON.stringify({ path: url.pathname, stream: body.stream, prompt }));
    const tool = body.tools?.find((item) => item.function.name === 'calculate');
    const lastUser = body.messages?.findLastIndex((message) => message.role === 'user') ?? -1;
    const hasResult = body.messages?.slice(lastUser + 1).some((message) => message.role === 'tool');
    const calls =
      promptText?.includes('calculate 2+2') && !hasResult && tool
        ? [{ index: 0, id: `call_${crypto.randomUUID()}`, type: 'function', function: { name: 'calculate', arguments: '{"expression":"2+2"}' } }]
        : undefined;
    const finishReason = calls ? 'tool_calls' : 'stop';
    if (!body.stream)
      return Response.json({
        ...base,
        object: 'chat.completion',
        choices: [
          { index: 0, message: { role: 'assistant', content: calls ? null : content, ...(calls ? { tool_calls: calls } : {}) }, finish_reason: finishReason },
        ],
        usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 },
      });
    return new Response(
      [
        {
          ...base,
          object: 'chat.completion.chunk',
          choices: [{ index: 0, delta: { role: 'assistant', ...(calls ? { tool_calls: calls } : { content }) }, finish_reason: null }],
        },
        {
          ...base,
          object: 'chat.completion.chunk',
          choices: [{ index: 0, delta: {}, finish_reason: finishReason }],
          usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 },
        },
      ]
        .map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`)
        .join('') + 'data: [DONE]\n\n',
      { headers: { 'content-type': 'text/event-stream' } },
    );
  },
});
