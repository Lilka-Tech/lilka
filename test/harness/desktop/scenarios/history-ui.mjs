import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { historyMarker, prepareStoppedHistoryFixture } from '../fixtures/datasets/history-offline.mjs';
import { seedQualitySmoke } from '../fixtures/datasets/seed-api.ts';
import { startModelFixture } from '../fixtures/model-http/index.ts';
import { doubleClickHistoryGlyph, inspectHistorySelection } from './history-selection.mjs';
import { readConversation, sha, submitThroughUi, until } from './local-campaign-utils.mjs';
import { messageText } from './quality-smoke.mjs';
export function visibleHistoryIndices(texts) {
  const values = texts.map((text) => {
    const match = /^HISTORY_INDEX_(\d{5})$/.exec(text);
    if (!match) throw Error('HISTORY_VISIBLE_ROW_IDENTITY');
    return Number(match[1]);
  });
  if (values.length > 200 || new Set(values).size !== values.length) throw Error('HISTORY_DOM_UNBOUNDED_OR_DUPLICATE');
  return values;
}
export function validateHistoryPrompt(request, dataset) {
  const text = JSON.stringify(request.messages);
  for (const marker of dataset.requiredPromptMarkers) if (!text.includes(marker)) throw Error('HISTORY_REQUIRED_CONTEXT_MISSING');
  for (const marker of [...dataset.forbiddenPromptMarkers, 'Conteúdo disponível nos detalhes da mensagem.'])
    if (text.includes(marker)) throw Error('HISTORY_EXCLUDED_OR_PROJECTED_CONTEXT_SENT');
}
export async function verifyHistoryCampaign(context, registerFixture, count) {
  let { page, client } = context;
  const { environment, signal } = context;
  let dataset;
  const prompt = `HISTORY_SEND_${count}`,
    final = `HISTORY_FINAL_${count}`;
  const fixture = await startModelFixture({
    scenario: {
      id: `history-${count}`,
      turns: [
        {
          id: 'history-send',
          expect: {
            model: 'fixture-model',
            stream: true,
            lastUserMessage: prompt,
            validate(request) {
              if (!dataset) throw Error('HISTORY_MANIFEST_NOT_READY');
              validateHistoryPrompt(request, dataset);
            },
          },
          chunks: [{ text: final }],
        },
      ],
    },
  });
  registerFixture(fixture);
  const workspace = path.join(environment.paths.workspaces, `history-${count}`);
  await mkdir(workspace, { recursive: true });
  const seeded = await seedQualitySmoke({ client, workspace, modelFixture: fixture });
  await client.agentRouter.updateAgent.mutate({ id: seeded.http.agentId, contextStrategy: 'compaction' });
  ({ page, client } = await context.restartApp({
    fixtureId: `history-${count}-offline-v1`,
    prepareStoppedDatabase: async (stopped) => {
      dataset = await prepareStoppedHistoryFixture({ ...stopped, seeded, count });
      return dataset;
    },
  }));
  const report = { scenario: `history${count}`, status: 'running', dataset, pages: [] },
    save = () => writeFile(path.join(environment.paths.artifacts, `history-ui-${count}.json`), JSON.stringify(report, null, 2));
  try {
    await page.evaluate((route) => {
      location.hash = route;
    }, `#/projects/${seeded.projectId}/work?conversation=${seeded.http.conversationId}`);
    const rows = page.getByText(/^HISTORY_INDEX_\d{5}$/),
      nav = page.getByRole('navigation', { name: /^(History navigation|Navegação do histórico)$/i }).first();
    const indices = () => rows.allTextContents().then(visibleHistoryIndices);
    await until(async () => {
      const list = await indices();
      if (list.length !== 100 || list.at(-1) !== count - 1) throw Error('HISTORY_LATEST_PAGE');
      return list;
    }, signal);
    let previous = await indices();
    const pages = Math.min(4, count / 100);
    report.pages.push({ first: previous[0], last: previous.at(-1), count: previous.length, sha256: sha(JSON.stringify(previous)) });
    for (let index = 1; index < pages; index++) {
      await nav.getByRole('button', { name: /^(Older messages|Mensagens anteriores)$/i }).click();
      const list = await until(async () => {
        const list = await indices();
        if (list.length !== 100 || list.at(-1) !== previous[0] - 1) throw Error('HISTORY_OLDER_NOT_ADVANCED');
        return list;
      }, signal);
      report.pages.push({ first: list[0], last: list.at(-1), count: list.length, sha256: sha(JSON.stringify(list)) });
      previous = list;
    }
    if (pages > 1) {
      await nav.getByRole('button', { name: /^(Newer messages|Mensagens seguintes)$/i }).click();
      await until(async () => {
        const list = await indices();
        if (list[0] !== previous.at(-1) + 1) throw Error('HISTORY_NEWER_NOT_ADVANCED');
        return list;
      }, signal);
    }
    const search = nav.getByRole('textbox', { name: /Search complete history|Buscar no histórico completo/i });
    await search.fill(dataset.searchMarker);
    await until(async () => {
      const list = await indices();
      if (list.length !== 1 || list[0] !== 1) throw Error('HISTORY_SEARCH_NOT_EXACT');
      return true;
    }, signal);
    const selectedMessage = page.locator('article.lk-agent-response').getByText(dataset.searchMarker, { exact: true });
    if ((await selectedMessage.count()) !== 1) throw Error('HISTORY_SELECTION_MESSAGE_NOT_UNIQUE');
    await search.press('Tab');
    report.selectionGeometry = await doubleClickHistoryGlyph(selectedMessage, dataset.searchMarker);
    const selectedArticle = selectedMessage.locator('xpath=ancestor::article[1]');
    // MessageSelectionLayer consumes the native Range on mouseup and renders
    // explicit source-backed marks. Read those marks after React commits.
    const selection = await until(async () => {
      const marks = await selectedArticle.locator('[data-message-active-selection]').allTextContents();
      const text = marks.join('');
      report.selectionAttempt = {
        text,
        marks: marks.length,
        source: 'message-active-selection',
        diagnostic: await selectedMessage.evaluate(inspectHistorySelection, { expected: dataset.searchMarker }),
      };
      if (text !== dataset.searchMarker) throw Error('HISTORY_SELECTION_NOT_EXACT');
      return { text, marks: marks.length, source: 'message-active-selection' };
    }, signal);
    report.selectionObservation = selection;
    await save();
    await page.getByRole('button', { name: /^(Comment on selection|Comentar seleção)$/i }).waitFor({ state: 'visible' });
    await page.keyboard.press('Escape');
    report.selection = true;
    await search.fill('');
    await until(async () => {
      const list = await indices();
      if (list.length !== 100 || list.at(-1) !== count - 1) throw Error('HISTORY_SEARCH_RESET_LATEST');
      return list;
    }, signal);
    await page
      .getByRole('status', { name: /Summarized context|Contexto resumido/i })
      .first()
      .waitFor({ state: 'visible' });
    await submitThroughUi(page, seeded.projectId, seeded.http.conversationId, prompt);
    await fixture.waitForEvent((event) => event.type === 'completed');
    const terminal = await until(async () => {
      const value = await readConversation(environment.env.LILKA_DATABASE_PATH, seeded.http.conversationId);
      if (value.runs.length !== 1 || value.runs[0].status !== 'completed') throw Error('HISTORY_SEND_NOT_COMPLETED');
      return value;
    }, signal);
    // Large history is checked through scoped SQL scalar counts, never by a capped
    // first8rows snapshot pretending it contains the new assistant.
    const { Database } = await import('bun:sqlite');
    const db = new Database(environment.env.LILKA_DATABASE_PATH, { readonly: true });
    try {
      const assistant = db
        .query("SELECT content FROM message_entity WHERE conversationId=? AND generationRunId=? AND role='assistant'")
        .get(seeded.http.conversationId, terminal.runs[0].id);
      if (!assistant || messageText(assistant) !== final) throw Error('HISTORY_SEND_CANONICAL_MISMATCH');
      const checkpoint = db.query('SELECT activeCheckpointId FROM context_checkpoint_pointer_entity WHERE ownerId=?').get(seeded.http.conversationId);
      if (checkpoint?.activeCheckpointId !== dataset.checkpointId) throw Error('HISTORY_CHECKPOINT_REPLACED_UNEXPECTEDLY');
      report.persistedRows = db.query('SELECT count(*) n FROM message_entity WHERE conversationId=?').get(seeded.http.conversationId).n;
    } finally {
      db.close();
    }
    fixture.assertComplete();
    if (fixture.events.filter((event) => event.type === 'accepted').length !== 1 || report.persistedRows !== count + 2)
      throw Error('HISTORY_REDISPATCH_OR_MISSING_ROWS');
    await page.getByText(final, { exact: true }).last().waitFor({ state: 'visible' });
    report.status = 'passed';
    await save();
    return report;
  } catch (error) {
    report.status = 'failed';
    report.failure = error.message;
    if (error.historySelectionDiagnostic) report.selectionGeometry = error.historySelectionDiagnostic;
    await save();
    throw error;
  }
}
