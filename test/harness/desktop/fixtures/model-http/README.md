# Local model protocol fixture

`startModelFixture({ scenario })` binds an OS-assigned port on `127.0.0.1`. Its `baseUrl` includes `/v1`. The fixture serves OpenAI-compatible `/models` and `/chat/completions`, exercised through Lilka's `CustomOpenAiCompatibleProviderFactory` and the real AI SDK in contract tests.

```ts
const fixture = await startModelFixture({
  scenario: {
    id: 'smoke',
    turns: [{
      id: 'first',
      expect: { model: 'fixture-model', lastUserMessage: 'hello', stream: true },
      chunks: [{ text: 'before' }, { barrier: 'continue' }, { text: 'after' }],
    }],
  },
});
await fixture.waitForEvent(event => event.type === 'barrier');
fixture.releaseBarrier('continue');
// After the real client finishes:
fixture.assertComplete();
await fixture.close();
```

Turns are consumed in request-arrival order. Each must assert a model plus exact messages, the last user message, or a custom synchronous validator. Exact request/context validation belongs in `expect.validate`. Tool names can be checked with `toolNames`. Unknown routes, extra requests, mismatches, and validator failures return HTTP 409 and make `assertComplete()` fail. No fallback response exists. Model-list discovery is recorded but does not consume a generation turn.

Chunks support text, reasoning, fragmented tool arguments, named barriers, explicit delay, malformed SSE data and transport disconnect. `error` scripts HTTP errors. Usage is synthetic. `expectedOutcome` defaults to `completed` (or `error-response` for scripted HTTP errors); cancellation/disconnect tests must explicitly expect those outcomes. The event ledger records metadata, not request headers or credentials.

`close()` aborts barrier/drain waits and closes connections and the listening port. The supervisor remains responsible for its independent deadline and process cleanup. This fixture alone is a protocol test boundary, not proof of packaged UI/backend/journal end-to-end acceptance. Concurrent role-addressed scenarios, additional provider formats, and all long-stream/fault-matrix profiles remain future extensions.
