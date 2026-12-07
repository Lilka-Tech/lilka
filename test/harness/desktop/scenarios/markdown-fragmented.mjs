import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { seedQualitySmoke } from '../fixtures/datasets/seed-api.ts';
import { startModelFixture } from '../fixtures/model-http/index.ts';
import { doubleClickHistoryGlyph } from './history-selection.mjs';
import { readConversation, submitThroughUi, until } from './local-campaign-utils.mjs';
import { messageText } from './quality-smoke.mjs';
export const MARKDOWN_GOLDEN =
  '# GFM_GOLDEN\n\nGFM_SELECTION_MARKER\n\n- alpha item\n- beta item\n\n| Name | Value |\n| --- | --- |\n| unicode | π🙂漢字 |\n\n[fixture link](https://fixture.invalid/golden)\n\n```js\nconst value = "π🙂漢字";\n```\n';
export const MARKDOWN_UNCLOSED = 'GFM_UNCLOSED\n\n```txt\n<literal> & untouched\n';
export function fragmentedMarkdownScenario() {
  return {
    id: 'fragmented-gfm-golden',
    turns: [MARKDOWN_GOLDEN, MARKDOWN_UNCLOSED].map((text, index) => ({
      id: `gfm-${index}`,
      expect: { model: 'fixture-model', stream: true, lastUserMessage: `GFM_PROMPT_${index}` },
      chunks: Array.from(text).map((text) => ({ text })),
    })),
  };
}
export function assertMarkdownGoldenDom(value, { unclosed = false } = {}) {
  const expected = unclosed
    ? { headings: [], chatTitles: [], listItems: [], tableRows: [], links: [], code: ['<literal> & untouched\n'] }
    : {
        headings: [],
        chatTitles: [{ text: 'GFM_GOLDEN', tag: 'DIV', directBodyChild: true, weight: '650', blockTags: ['DIV', 'P', 'UL', 'DIV', 'P', 'PRE'] }],
        listItems: ['alpha item', 'beta item'],
        tableRows: [
          ['Name', 'Value'],
          ['unicode', 'π🙂漢字'],
        ],
        links: [{ text: 'fixture link', href: 'https://fixture.invalid/golden' }],
        code: ['const value = "π🙂漢字";\n'],
      };
  if (!isDeepStrictEqual(value, expected)) throw Error('GFM_FINAL_DOM_GOLDEN_MISMATCH');
  return true;
}
export function readMarkdownGoldenDom(root) {
  const titles = [...root.querySelectorAll('div')].filter((node) => node.textContent === 'GFM_GOLDEN' && node.children.length === 0);
  return {
    chatTitles: titles.map((node) => ({
      text: node.textContent,
      tag: node.tagName,
      directBodyChild: node.parentElement?.getAttribute('dir') === 'auto',
      weight: node.style.fontWeight,
      blockTags: [...node.parentElement.children].map((child) => child.tagName),
    })),
    headings: [...root.querySelectorAll('h1')].map((node) => node.textContent),
    listItems: [...root.querySelectorAll('li')].map((node) => node.textContent),
    tableRows: [...root.querySelectorAll('tr')].map((row) => [...row.querySelectorAll('th,td')].map((node) => node.textContent)),
    links: [...root.querySelectorAll('a[href]')].map((node) => ({ text: node.textContent, href: node.getAttribute('href') })),
    code: [...root.querySelectorAll('pre code')].map((node) => node.textContent),
  };
}
export function markdownDomDiagnostic(value) {
  const bounded = (text) => {
    const source = String(text ?? '');
    return {
      text: source.slice(0, 2048),
      characters: source.length,
      codePoints: Array.from(source.slice(0, 256), (char) => char.codePointAt(0)),
      truncated: source.length > 2048,
    };
  };
  return {
    chatTitles: value.chatTitles ?? [],
    headings: value.headings.slice(0, 8).map(bounded),
    listItems: value.listItems.slice(0, 16).map(bounded),
    tableRows: value.tableRows.slice(0, 16).map((row) => row.slice(0, 8).map(bounded)),
    links: value.links.slice(0, 8).map((link) => ({ text: bounded(link.text), href: bounded(link.href) })),
    code: value.code.slice(0, 8).map(bounded),
    counts: {
      headings: value.headings.length,
      listItems: value.listItems.length,
      tableRows: value.tableRows.length,
      links: value.links.length,
      code: value.code.length,
    },
  };
}
export function assertFragmentedMarkdownDurable(snapshot, index, text) {
  const assistants = snapshot.messages.filter((row) => row.role === 'assistant'),
    users = snapshot.messages.filter((row) => row.role === 'user'),
    assistant = assistants[index],
    run = snapshot.runs[index];
  if (
    snapshot.runs.length !== index + 1 ||
    assistants.length !== index + 1 ||
    users.length !== index + 1 ||
    snapshot.runs.some((row) => row.status !== 'completed') ||
    assistant?.lifecycleStatus !== 'completed' ||
    assistant.generationRunId !== run?.id ||
    messageText(assistant) !== text ||
    messageText(users[index]) !== `GFM_PROMPT_${index}`
  )
    throw Error('GFM_DURABLE_CANONICAL_MISMATCH');
  return { assistantId: assistant.id, runId: run.id, characters: text.length };
}
async function readCodeFontDiagnostic(page, assistant) {
  const result = {
    scope: 'read-only-renderer-font-diagnostic',
    computed: await assistant
      .locator('pre code')
      .first()
      .evaluate((node) => {
        const style = getComputedStyle(node);
        return { fontFamily: style.fontFamily.slice(0, 512), fontSize: style.fontSize, fontWeight: style.fontWeight, textCharacters: node.textContent.length };
      }),
    platform: { status: 'unavailable' },
  };
  let session;
  try {
    session = await page.context().newCDPSession(page);
    await session.send('DOM.enable');
    await session.send('CSS.enable');
    const { root } = await session.send('DOM.getDocument', { depth: 0 });
    const { nodeId } = await session.send('DOM.querySelector', { nodeId: root.nodeId, selector: 'article.lk-agent-response pre code' });
    if (!nodeId) throw Error('CODE_FONT_NODE_UNAVAILABLE');
    const { fonts } = await session.send('CSS.getPlatformFontsForNode', { nodeId });
    result.platform = {
      status: 'available',
      fonts: fonts.slice(0, 16).map((font) => ({
        familyName: String(font.familyName).slice(0, 256),
        postScriptName: String(font.postScriptName).slice(0, 256),
        isCustomFont: font.isCustomFont,
        glyphCount: font.glyphCount,
      })),
      truncated: fonts.length > 16,
    };
  } catch (error) {
    result.platform = { status: 'unavailable', reason: String(error.message).slice(0, 512) };
  } finally {
    await session?.detach().catch(() => {});
  }
  return result;
}
export async function verifyFragmentedMarkdown(context, registerFixture) {
  const { page, client, environment, signal } = context,
    fixture = await startModelFixture({ scenario: fragmentedMarkdownScenario() });
  registerFixture(fixture);
  const workspace = path.join(environment.paths.workspaces, 'markdown-fragmented');
  await mkdir(workspace, { recursive: true });
  const seed = await seedQualitySmoke({ client, workspace, modelFixture: fixture });
  const report = {
      status: 'running',
      scenario: 'markdown-fragmented',
      fixturesOnly: true,
      cases: [],
      selection: 'normal-native-glyph-doubleclick',
      copy: 'normal-copy-response-button-and-native-composer-paste',
      eventToPaintMeasured: false,
    },
    save = () => writeFile(path.join(environment.paths.artifacts, 'markdown-fragmented.json'), JSON.stringify(report, null, 2));
  try {
    for (const [index, text] of [MARKDOWN_GOLDEN, MARKDOWN_UNCLOSED].entries()) {
      await submitThroughUi(page, seed.projectId, seed.http.conversationId, `GFM_PROMPT_${index}`);
      await fixture.waitForEvent((event) => event.type === 'completed' && event.turnId === `gfm-${index}`);
      const durable = await until(
        async () => assertFragmentedMarkdownDurable(await readConversation(environment.env.LILKA_DATABASE_PATH, seed.http.conversationId), index, text),
        signal,
      );
      const assistant = page.locator('article.lk-agent-response').filter({ hasText: index ? 'GFM_UNCLOSED' : 'GFM_GOLDEN' });
      const dom = await until(async () => {
        if ((await assistant.count()) !== 1 || !(await assistant.isVisible())) throw Error('GFM_ASSISTANT_NOT_VISIBLE_UNIQUE');
        const value = await assistant.evaluate(readMarkdownGoldenDom);
        report.lastDomObservation = { index, durable, observedAt: new Date().toISOString(), actual: markdownDomDiagnostic(value) };
        assertMarkdownGoldenDom(value, { unclosed: index === 1 });
        return value;
      }, signal);
      if (index === 0) {
        report.codeFontDiagnostic = await readCodeFontDiagnostic(page, assistant);
        await save();
        const marker = assistant.getByText('GFM_SELECTION_MARKER', { exact: true });
        report.selectionGeometry = await doubleClickHistoryGlyph(marker, 'GFM_SELECTION_MARKER');
        await until(async () => {
          const marks = await assistant.locator('[data-message-active-selection]').allTextContents();
          if (marks.join('') !== 'GFM_SELECTION_MARKER') throw Error('GFM_SELECTION_NOT_EXACT');
          return true;
        }, signal);
        await page.getByRole('button', { name: /^(Comment on selection|Comentar seleção)$/i }).waitFor({ state: 'visible' });
        await page.keyboard.press('Escape');
      }
      await assistant.getByRole('button', { name: /^(Copy response|Copiar resposta)$/i }).click();
      await assistant.getByRole('button', { name: /^(Copied|Copiado)$/i }).waitFor({ state: 'visible' });
      const composer = page.getByRole('textbox', { name: /^(Message|Mensagem)$/i });
      await composer.fill('');
      await composer.focus();
      await page.keyboard.press(process.platform === 'darwin' ? 'Meta+v' : 'Control+v');
      const pasted = await until(async () => {
        const value = await composer.inputValue();
        if (value !== text) throw Error('GFM_COPIED_CANONICAL_MISMATCH');
        return { exact: true, characters: value.length };
      }, signal);
      await composer.fill('');
      report.cases.push({ index, durable, unclosed: index === 1, dom, pasted, fragmentCharacters: Array.from(text).length });
      await save();
    }
    fixture.assertComplete();
    if (fixture.events.filter((event) => event.type === 'accepted').length !== 2) throw Error('GFM_EXTRA_DISPATCH');
    report.status = 'passed';
    await save();
    return report;
  } catch (error) {
    report.status = 'failed';
    report.failure = error.message;
    await save();
    throw error;
  }
}
