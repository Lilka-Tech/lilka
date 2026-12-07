import { Database } from 'bun:sqlite';
import { assertConversationOracle } from './quality-smoke.mjs';
export async function until(fn, signal, timeoutMs = 30000) {
  const deadline = performance.now() + timeoutMs;
  let last;
  while (performance.now() < deadline) {
    signal?.throwIfAborted();
    try {
      const v = await fn();
      if (v !== false && v !== null && v !== undefined) return v;
    } catch (e) {
      last = e;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw last ?? Error('ACP_LOCAL_WAIT_TIMEOUT');
}
export async function navigate(page, seed) {
  await page.evaluate((route) => {
    location.hash = route;
  }, `#/projects/${seed.projectId}/work?conversation=${seed.conversationId}`);
  await page.getByRole('textbox', { name: /^(Message|Mensagem)$/i }).waitFor({ state: 'visible', timeout: 30000 });
}
export function latestRun(file, conversationId) {
  const db = new Database(file, { readonly: true });
  try {
    return db
      .query('SELECT id,status,error,errorCode FROM conversation_generation_run_entity WHERE conversationId=? ORDER BY rowid DESC LIMIT 1')
      .get(conversationId);
  } finally {
    db.close();
  }
}
export async function submit(context, seed, prompt) {
  await navigate(context.page, seed);
  const previous = latestRun(context.environment.env.LILKA_DATABASE_PATH, seed.conversationId)?.id;
  await context.page.getByRole('textbox', { name: /^(Message|Mensagem)$/i }).fill(prompt);
  await context.page.getByRole('button', { name: /^(Send|Enviar)$/i }).click();
  return until(() => {
    const run = latestRun(context.environment.env.LILKA_DATABASE_PATH, seed.conversationId);
    return run?.id !== previous ? run : null;
  }, context.signal);
}
export async function completed(context, seed, turns) {
  await until(async () => {
    const result = await context.client.messageRouter.queryConversationMessagesPage.query({
      conversationId: seed.conversationId,
      limit: 100,
    });
    return assertConversationOracle(result.messages, turns);
  }, context.signal);
  return latestRun(context.environment.env.LILKA_DATABASE_PATH, seed.conversationId);
}
export async function stopByUi(context, seed) {
  await navigate(context.page, seed);
  await context.page.getByRole('button', { name: /^(Stop generation|Interromper a geração)$/i }).click();
  return terminal(context, seed);
}
export async function terminal(context, seed, timeoutMs = 30000) {
  return until(
    () => {
      const run = latestRun(context.environment.env.LILKA_DATABASE_PATH, seed.conversationId);
      return run && ['completed', 'error', 'cancelled'].includes(run.status) ? run : null;
    },
    context.signal,
    timeoutMs,
  );
}
export async function answerHumanUi(context, { title = 'Synthetic choice', answer = 'continue' } = {}) {
  const form = context.page.getByRole('form', { name: title, exact: true });
  await form.waitFor({ state: 'visible', timeout: 30000 });
  await form.getByRole('radio', { name: answer, exact: true }).check();
  await form.getByRole('button', { name: /^(Confirm|Confirmar)$/i }).click();
}
export async function assertFixtureExited(context, fixture, timeoutMs = 10000) {
  const pids = new Set([...fixture.owned.keys()]);
  return until(
    async () => {
      const snapshot = await context.observeResources();
      if (snapshot.status !== 'available') throw Error('ACP_LOCAL_NATIVE_OWNERSHIP_UNAVAILABLE');
      return snapshot.processes.every((p) => !pids.has(p.pid)) ? { remaining: 0, observedPids: [...pids] } : null;
    },
    context.signal,
    timeoutMs,
  );
}
export async function idle(context, ms) {
  const end = performance.now() + ms;
  while (performance.now() < end) {
    context.signal?.throwIfAborted();
    await new Promise((r) => setTimeout(r, Math.min(100, end - performance.now())));
  }
}
