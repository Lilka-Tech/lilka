import { createHash } from 'node:crypto';

const PATH = 'messageRouter.subscribeConversationGeneration';
export function unwrapReplayWire(packet) {
  const data = packet?.result?.data;
  return data?.json ?? data;
}
/** Real Playwright websocket pass-through. Payloads/operation IDs are never rewritten. */
export async function installReplayUiTransport(page, { prefix = 'SC20_REASON_A' } = {}) {
  if (typeof page.routeWebSocket !== 'function') throw Error('SC20_REAL_WEBSOCKET_ROUTING_UNAVAILABLE');
  const state = {
    connections: 0,
    subscriptions: [],
    retired: [],
    frames: 0,
    blockedFrames: 0,
    blockedBytes: 0,
    gaps: 0,
    captured: null,
    held: false,
    reconnects: 0,
    staleReplays: 0,
    ledger: [],
  };
  let active,
    closeActive,
    failure,
    enabled = true;
  const ids = new Map();
  let targetRun;
  const record = (value) => {
    if (state.ledger.length >= 256) throw Error('SC20_WIRE_LEDGER_CAP');
    state.ledger.push(value);
  };
  const handler = (route) => {
    if (!enabled) {
      route.connectToServer();
      return;
    }
    const url = new URL(route.url());
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) {
      failure = Error('SC20_NON_LOOPBACK_SOCKET');
      route.close();
      return;
    }
    if (++state.connections > 16) {
      failure = Error('SC20_SOCKET_CAP');
      route.close();
      return;
    }
    const server = route.connectToServer();
    active = route;
    const connection = state.connections;
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      route.close({ code: 1001, reason: 'fixture actual partial delivery interruption' });
      server.close({ code: 1001, reason: 'fixture actual partial delivery interruption' });
    };
    closeActive = close;
    route.onClose?.(() => {
      if (!closed) {
        closed = true;
        server.close();
      }
    });
    server.onClose?.(() => {
      if (!closed) {
        closed = true;
        route.close();
      }
    });
    route.onMessage((message) => {
      if (closed) return;
      try {
        if (Buffer.byteLength(message) > 262144) throw Error('SC20_WIRE_FRAME_CAP');
        if ((typeof message === 'string' && message.startsWith('{')) || (typeof message === 'string' && message.startsWith('['))) {
          for (const packet of [JSON.parse(message)].flat()) {
            if (packet.method === 'subscription' && packet.params?.path === PATH) {
              const input = packet.params.input?.json ?? packet.params.input;
              ids.set(`${connection}:${packet.id}`, input.runId);
              state.subscriptions.push({ connection, id: packet.id, runId: input.runId, fromEventIndex: input.fromEventIndex ?? 0 });
              if (state.subscriptions.length > 64) throw Error('SC20_SUBSCRIPTION_CAP');
            } else if (packet.method === 'subscription.stop') {
              const runId = ids.get(`${connection}:${packet.id}`);
              if (runId) {
                state.retired.push({ connection, id: packet.id, runId, kind: 'client-stop' });
                if (state.retired.length > 64) throw Error('SC20_RETIRED_CAP');
              }
            }
          }
        }
        server.send(message);
      } catch (error) {
        failure = error;
        route.close();
      }
    });
    server.onMessage((message) => {
      if (closed) return;
      try {
        state.frames++;
        if (Buffer.byteLength(message) > 262144) throw Error('SC20_WIRE_FRAME_CAP');
        let packets;
        try {
          packets = JSON.parse(String(message));
        } catch {
          route.send(message);
          return;
        }
        const array = Array.isArray(packets),
          allowed = [];
        for (const packet of array ? packets : [packets]) {
          const event = unwrapReplayWire(packet),
            runId = ids.get(`${connection}:${packet.id}`);
          if (packet.result?.type === 'stopped' && runId) {
            state.retired.push({ connection, id: packet.id, runId, kind: 'server-stopped' });
            if (state.retired.length > 64) throw Error('SC20_RETIRED_CAP');
          }
          if (event?.type === 'stream-resync-required' && runId === targetRun) {
            state.gaps++;
            record({ kind: 'actual-server-gap', connection, runId, eventIndex: event.eventIndex, baseEventIndex: event.baseEventIndex });
          }
          if (runId === targetRun && event && state.held) {
            state.blockedFrames++;
            state.blockedBytes += Buffer.byteLength(JSON.stringify(packet));
            if (state.blockedBytes > 8 * 1024 * 1024) throw Error('SC20_BLOCKED_WIRE_CAP');
            continue;
          }
          allowed.push(packet);
          if (!state.captured && runId && String(event?.text ?? event?.textDelta ?? event?.delta ?? '') === prefix) {
            if (!event.journalSource || !Number.isSafeInteger(event.eventIndex)) throw Error('SC20_SOURCE_FRAME_REQUIRED');
            targetRun = runId;
            const raw = JSON.stringify(packet);
            state.captured = {
              packet,
              raw,
              source: event.journalSource,
              eventIndex: event.eventIndex,
              runId,
              connection,
              sha256: createHash('sha256').update(raw).digest('hex'),
            };
            state.held = true;
            record({ kind: 'delivered-prefix', runId, eventIndex: event.eventIndex, source: event.journalSource });
          }
        }
        if (allowed.length) route.send(JSON.stringify(array ? allowed : allowed[0]));
      } catch (error) {
        failure = error;
        route.close();
      }
    });
  };
  await page.routeWebSocket('**/*', handler);
  return {
    state,
    check() {
      if (failure) throw failure;
    },
    disconnect() {
      if (!state.captured || !state.held) throw Error('SC20_NOT_PARTIALLY_DELIVERED');
      state.held = false;
      state.reconnects++;
      closeActive();
    },
    replayStale() {
      if (!state.captured || !active) throw Error('SC20_STALE_FRAME_MISSING');
      if (!state.retired.some((x) => x.runId === state.captured.runId)) throw Error('SC20_OLD_RUN_NOT_RETIRED_ON_WIRE');
      active.send(state.captured.raw);
      state.staleReplays++;
      record({
        kind: 'replayed-original-envelope',
        originalConnection: state.captured.connection,
        originalRunId: state.captured.runId,
        sha256: state.captured.sha256,
      });
    },
    async close() {
      state.held = false;
      enabled = false;
      closeActive?.();
    },
    assert() {
      if (failure) throw failure;
      if (!state.captured || state.reconnects !== 1 || state.blockedFrames < 1 || state.gaps < 1) throw Error('SC20_ACTUAL_UI_DISRUPTION_NOT_PROVEN');
    },
  };
}

export function rendererReplayPageRecord(input, page) {
  if (
    !input ||
    typeof input.runId !== 'string' ||
    typeof input.conversationId !== 'string' ||
    !page ||
    !Array.isArray(page.events) ||
    page.events.length > 8192
  )
    throw Error('SC20_RENDERER_REPLAY_DTO_INVALID');
  return {
    input: {
      conversationId: input.conversationId,
      runId: input.runId,
      ...(input.executionId ? { executionId: input.executionId, afterSequence: input.afterSequence, afterPartIndex: input.afterPartIndex } : {}),
    },
    executionId: page.executionId,
    status: page.status,
    terminal: page.terminal,
    watermark: page.watermark,
    events: page.events.map((event) => {
      const payload = event.payload ?? {},
        text = String(payload.text ?? payload.textDelta ?? payload.delta ?? '');
      return {
        cursor: event.cursor,
        type: payload.type,
        source: payload.journalSource ?? null,
        textCharacters: text.length,
        textSha256: createHash('sha256').update(text).digest('hex'),
        startsCapturedAB: text.startsWith('SC20_REASON_ASC20_REASON_B'),
      };
    }),
  };
}
export function assertRendererReplayProgress(records, { runId, conversationId, captured }) {
  const pages = records.filter((page) => page.input.runId === runId);
  if (pages.length < 2) throw Error('SC20_RENDERER_REPLAY_CURSOR_NOT_OBSERVED');
  let last,
    parts = 0,
    continued = 0,
    ab = false;
  const ids = new Set();
  for (const page of pages) {
    if (page.input.conversationId !== conversationId) throw Error('SC20_REPLAY_FOREIGN_OWNER');
    if (last) {
      if (page.input.executionId !== last.executionId || page.input.afterSequence !== last.sequence || page.input.afterPartIndex !== last.partIndex)
        throw Error('SC20_RENDERER_NEXT_CURSOR_NOT_EXACT');
      continued++;
    }
    for (const event of page.events) {
      const c = event.cursor;
      if (
        !c ||
        c.executionId !== page.executionId ||
        !Number.isSafeInteger(c.sequence) ||
        !Number.isSafeInteger(c.partIndex) ||
        c.sequence < 1 ||
        c.partIndex < 0 ||
        (last && (c.executionId !== last.executionId || c.sequence < last.sequence || (c.sequence === last.sequence && c.partIndex <= last.partIndex)))
      )
        throw Error('SC20_RENDERER_REPLAY_CURSOR_REGRESSION');
      const id = `${c.executionId}:${c.sequence}:${c.partIndex}`;
      if (ids.has(id)) throw Error('SC20_RENDERER_DUPLICATE_PART');
      if (last && c.sequence === last.sequence && c.partIndex !== last.partIndex + 1) throw Error('SC20_RENDERER_PART_HOLE');
      ids.add(id);
      parts++;
      last = c;
      if (
        event.startsCapturedAB &&
        event.source?.streamKey === captured.source.streamKey &&
        event.source.sourceStart <= captured.source.sourceStart &&
        event.source.sourceEnd > captured.source.sourceEnd
      )
        ab = true;
    }
  }
  if (!continued || !ab) throw Error('SC20_RENDERER_COALESCED_SOURCE_NOT_PROVEN');
  return {
    pages: pages.length,
    parts,
    continuations: continued,
    lastAppliedCursor: last,
    coalescedCapturedAB: true,
    pageContract: 'whole durable batches; not a partial-page UI contract',
    duplicateParts: 0,
  };
}
export function observeRendererReplayPages(page, { closeTimeoutMs = 2000 } = {}) {
  if (!Number.isSafeInteger(closeTimeoutMs) || closeTimeoutMs < 1 || closeTimeoutMs > 2000) throw Error('SC20_REPLAY_CLOSE_TIMEOUT_INVALID');
  const limits = { requests: 128, outstanding: 4, responseBytes: 524288, totalResponseBytes: 4 * 1024 * 1024 };
  let closed = false,
    failure,
    nextOrdinal = 0,
    nextFlush = 0;
  const state = {
    requests: 0,
    pages: [],
    abortedResponses: 0,
    limits,
    peakOutstanding: 0,
    outstanding: 0,
    totalResponseBytes: 0,
    ignoredAfterFailure: 0,
    capFailure: null,
  };
  const pending = new Set(),
    completed = new Map();
  const outstanding = () => {
    state.outstanding = pending.size + completed.size;
  };
  const fail = (error, kind, ordinal) => {
    if (!failure) {
      failure = error;
      if (kind)
        state.capFailure = {
          kind,
          ordinal,
          requests: state.requests,
          outstanding: pending.size + completed.size,
          totalResponseBytes: state.totalResponseBytes,
        };
    }
  };
  const flush = () => {
    while (completed.has(nextFlush)) {
      const value = completed.get(nextFlush);
      completed.delete(nextFlush++);
      if (value) state.pages.push(value);
    }
    outstanding();
  };
  const parseInput = (request) => {
    const input = new URL(request.url()).searchParams.get('input');
    if (!input || input.length > 8192) throw Error('SC20_REPLAY_REQUEST_INPUT_INVALID');
    const value = JSON.parse(input);
    return value.json ?? value;
  };
  const listener = (response) => {
    if (closed) return;
    if (!new URL(response.url()).pathname.includes('messageRouter.queryConversationGenerationReplayPage')) return;
    state.requests++;
    if (failure) {
      state.ignoredAfterFailure++;
      return;
    }
    if (state.requests > limits.requests) {
      fail(Error('SC20_REPLAY_OBSERVER_CAP'), 'requests', nextOrdinal);
      return;
    }
    const slots = pending.size + completed.size;
    if (slots >= limits.outstanding) {
      fail(Error('SC20_REPLAY_OBSERVER_CAP'), 'outstanding-responses', nextOrdinal);
      return;
    }
    const ordinal = nextOrdinal++;
    state.peakOutstanding = Math.max(state.peakOutstanding, slots + 1);
    const task = (async () => {
      const bytes = await response.body();
      if (closed) return;
      state.totalResponseBytes += bytes.length;
      if (bytes.length > limits.responseBytes) {
        fail(Error('SC20_REPLAY_RESPONSE_CAP'), 'response-bytes', ordinal);
        return;
      }
      if (state.totalResponseBytes > limits.totalResponseBytes) {
        fail(Error('SC20_REPLAY_RESPONSE_TOTAL_CAP'), 'total-response-bytes', ordinal);
        return;
      }
      const value = JSON.parse(bytes.toString()),
        dto = value.result?.data?.json ?? value.result?.data;
      if (response.status() !== 200 || !dto) throw Error('SC20_REPLAY_RESPONSE_ERROR');
      completed.set(ordinal, rendererReplayPageRecord(parseInput(response.request()), dto));
    })()
      .catch((error) => {
        if (response.request().failure()?.errorText?.includes('ERR_ABORTED')) state.abortedResponses++;
        else fail(error);
        completed.set(ordinal, null);
      })
      .finally(() => {
        pending.delete(task);
        if (closed) completed.delete(ordinal);
        else flush();
        outstanding();
      });
    pending.add(task);
    outstanding();
  };
  page.on('response', listener);
  return {
    state,
    check() {
      if (failure) throw failure;
    },
    async close() {
      closed = true;
      page.off('response', listener);
      let timer;
      try {
        await Promise.race([
          Promise.all(pending),
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(Error('SC20_REPLAY_OBSERVER_CLOSE_TIMEOUT')), closeTimeoutMs);
          }),
        ]);
        completed.clear();
        outstanding();
        if (failure) throw failure;
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
