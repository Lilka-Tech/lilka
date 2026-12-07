import { createHash, randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { until } from './local-campaign-utils.mjs';

export const EDITOR_HISTORY_LINES = 600;
export const EDITOR_FILE_OPEN_SELECTOR = 'aside[aria-label] button[title="fixture-editor-retention.ts"]';
export function editorRetentionFixtureText() {
  return (
    'export const fixtureValue = 1;\n' +
    Array.from({ length: EDITOR_HISTORY_LINES }, (_, index) => `// SC08_LINE_${String(index).padStart(4, '0')}`).join('\n') +
    '\n'
  );
}
export function editorViewportIndices(lines) {
  const indices = lines.flatMap((line) => {
    const match = /SC08_LINE_(\d{4})/.exec(line);
    return match ? [Number(match[1])] : [];
  });
  if (
    indices.length < 2 ||
    indices.length > 200 ||
    indices.some((value, index) => value < 0 || value >= EDITOR_HISTORY_LINES || (index > 0 && value !== indices[index - 1] + 1))
  )
    throw Error('EDITOR_VIEWPORT_NOT_CONTIGUOUS');
  return indices;
}
export function assertEditorScrollRetained(before, after) {
  if (before[0] <= 0 || before.at(-1) >= EDITOR_HISTORY_LINES - 1 || JSON.stringify(before) !== JSON.stringify(after))
    throw Error('EDITOR_SCROLL_POSITION_NOT_RETAINED');
  return true;
}
export function readEditorViewportDiagnostic(node) {
  const clip = node.closest('.monaco-editor')?.querySelector('.monaco-scrollable-element') ?? node.closest('.monaco-editor') ?? node;
  const viewport = clip.getBoundingClientRect();
  const rows = [...node.querySelectorAll('.view-line')];
  return {
    totalRows: rows.length,
    truncated: rows.length > 200,
    viewport: { top: viewport.top, bottom: viewport.bottom, left: viewport.left, right: viewport.right },
    rows: rows.slice(0, 200).map((line, domIndex) => {
      const rect = line.getBoundingClientRect();
      return {
        domIndex,
        text: (line.textContent ?? '').replace(/\u00a0/g, ' ').slice(0, 512),
        top: rect.top,
        bottom: rect.bottom,
        left: rect.left,
        right: rect.right,
        height: rect.height,
        styleTop: line.style.top,
      };
    }),
  };
}
export function editorVisualLines(proof) {
  const v = proof.viewport;
  if (proof.truncated || !Number.isFinite(v.top) || !Number.isFinite(v.bottom) || v.bottom <= v.top) throw Error('EDITOR_VIEWPORT_GEOMETRY_INVALID');
  const rows = proof.rows
    .filter((row) => {
      if (![row.top, row.bottom, row.height].every(Number.isFinite) || row.height <= 0 || row.bottom <= row.top) throw Error('EDITOR_LINE_GEOMETRY_INVALID');
      return row.bottom > v.top && row.top < v.bottom;
    })
    .sort((a, b) => a.top - b.top || a.domIndex - b.domIndex);
  if (rows.some((row, index) => index > 0 && row.top <= rows[index - 1].top)) throw Error('EDITOR_LINE_GEOMETRY_DUPLICATE');
  return rows.map((row) => row.text);
}
export async function wheelEditorToInterior({
  read,
  act,
  signal,
  maxActions = 16,
  timeoutMs = 20000,
  pause = () => new Promise((resolve) => setTimeout(resolve, 100)),
  now = () => performance.now(),
}) {
  if (!Number.isSafeInteger(maxActions) || maxActions < 1 || maxActions > 16 || !Number.isFinite(timeoutMs) || timeoutMs <= 0 || timeoutMs > 20000)
    throw Error('EDITOR_WHEEL_LIMIT_INVALID');
  const deadline = now() + timeoutMs,
    observations = [];
  const sample = async () => {
    signal?.throwIfAborted();
    const value = await read();
    signal?.throwIfAborted();
    return value;
  };
  let previous = await sample();
  const initialFirst = previous[0];
  const interior = (value) => value[0] < initialFirst && value[0] > 0 && value.at(-1) < EDITOR_HISTORY_LINES - 1;
  for (let action = 0; action < maxActions && now() < deadline; action++) {
    signal?.throwIfAborted();
    await act();
    const actionStarted = now();
    let next = await sample();
    while (now() < deadline && !interior(next) && next[0] >= previous[0] && now() - actionStarted < 500) {
      await pause();
      next = await sample();
    }
    const observation = { action: action + 1, before: previous, after: next, settlePolls: 0 };
    observations.push(observation);
    // Once movement reaches the interior, stop injecting wheel input. Native smooth
    // scrolling must finish under observation rather than restart on every sample.
    while (interior(next) && now() < deadline) {
      await pause();
      const settled = await sample();
      observation.settlePolls++;
      observation.after = settled;
      if (now() <= deadline && JSON.stringify(settled) === JSON.stringify(next)) {
        signal?.throwIfAborted();
        return { indices: settled, observations, settledSamples: 2 };
      }
      next = settled;
    }
    previous = next;
  }
  throw Object.assign(Error('EDITOR_WHEEL_NOT_IN_MIDDLE'), { wheelObservations: observations });
}
export async function activateEditorExplorer(page, signal) {
  const segment = page.locator('.lk-work-aux-segment[data-view="files"]:visible');
  if ((await segment.count()) !== 1) throw Error('EDITOR_FILES_SEGMENT_NOT_UNIQUE');
  const trigger = segment.locator('button.lk-work-aux-segment__trigger');
  if ((await trigger.count()) !== 1) throw Error('EDITOR_FILES_TRIGGER_NOT_UNIQUE');
  await trigger.click();
  await until(async () => {
    if ((await segment.getAttribute('data-active')) !== 'true') throw Error('EDITOR_FILES_NOT_ACTIVE');
    return true;
  }, signal);
  signal?.throwIfAborted();
  await trigger.click();
  return { activation: 'public-files-trigger-activate-then-navigate-root' };
}
export function editorBufferProof(actual, expected) {
  const hash = (text) => createHash('sha256').update(text).digest('hex');
  let mismatchOffset = null;
  for (let i = 0; i < Math.max(actual.length, expected.length); i++)
    if (actual[i] !== expected[i]) {
      mismatchOffset = i;
      break;
    }
  return {
    exact: actual === expected,
    characters: actual.length,
    expectedCharacters: expected.length,
    sha256: hash(actual),
    expectedSha256: hash(expected),
    mismatchOffset,
  };
}
export async function assertNativeEditorUndoBuffer({ page, input, expected, signal, nonce = randomUUID(), onProof = () => {} }) {
  const shortcut = process.platform === 'darwin' ? 'Meta' : 'Control',
    composer = page.getByRole('textbox', { name: /^(Message|Mensagem)$/i });
  const sentinel = `EDITOR_CLIPBOARD_${nonce}`;
  if (sentinel.length > 256) throw Error('EDITOR_SENTINEL_INVALID');
  try {
    await composer.fill('');
    if ((await composer.inputValue()) !== '') throw Error('EDITOR_COMPOSER_NOT_EMPTY');
    await composer.fill(sentinel);
    await composer.focus();
    await page.keyboard.press(`${shortcut}+a`);
    await page.keyboard.press(`${shortcut}+c`);
    await composer.fill('');
    await page.keyboard.press(`${shortcut}+v`);
    if ((await composer.inputValue()) !== sentinel) throw Error('EDITOR_CLIPBOARD_SENTINEL_NOT_FRESH');
    await composer.fill('');
    await input.focus();
    await page.keyboard.press(`${shortcut}+a`);
    await page.keyboard.press(`${shortcut}+c`);
    await composer.focus();
    await page.keyboard.press(`${shortcut}+v`);
    const actual = await composer.inputValue(),
      proof = editorBufferProof(actual, expected);
    onProof({ ...proof, sentinelReplaced: actual !== sentinel, method: 'native-select-all-copy-and-owned-composer-paste', freshSentinel: true });
    signal?.throwIfAborted();
    if (!proof.exact || actual === sentinel) throw Error('EDITOR_UNDO_DID_NOT_RESTORE_EXACT_ORIGINAL');
    return proof;
  } finally {
    await composer.fill('');
  }
}
/** Real Monaco input/undo through the packaged UI. Never invokes its model API. */
export async function verifyEditorRetention({ page, quality, environment, signal, mark = () => {} }) {
  let lastViewport, wheelObservation, fileOpenObservation, endBeforeEditDiagnostic, undoBufferProof;
  try {
    const scope = quality.fixtureScope;
    if (!scope?.workspace || !scope.projectId) throw new Error('EDITOR_FIXTURE_SCOPE_REQUIRED');
    const filePath = path.join(scope.workspace, 'fixture-editor-retention.ts');
    const original = editorRetentionFixtureText();
    await writeFile(filePath, original);
    signal?.throwIfAborted();
    if (await page.locator('.monaco-editor').count()) throw new Error('MONACO_MOUNTED_BEFORE_FIRST_EDITOR_USE');
    const files = page.locator('.lk-work-aux-segment[data-view="files"] button').first();
    const conversations = page.locator('.lk-work-aux-segment[data-view="conversations"] button').first();
    const firstNavigationStarted = performance.now();
    await activateEditorExplorer(page, signal);
    const fileOpen = page.locator(`${EDITOR_FILE_OPEN_SELECTOR}:visible`);
    await fileOpen.waitFor({ state: 'visible', timeout: 20000 });
    fileOpenObservation = {
      exactVisibleMatches: await fileOpen.count(),
      candidates: await page.getByRole('button', { name: /fixture-editor-retention\.ts/i }).evaluateAll((nodes) =>
        nodes.slice(0, 16).map((node) => ({
          title: (node.getAttribute('title') ?? '').slice(0, 256),
          ariaLabel: (node.getAttribute('aria-label') ?? '').slice(0, 256),
          text: (node.textContent ?? '').slice(0, 256),
        })),
      ),
    };
    if (fileOpenObservation.exactVisibleMatches !== 1) throw Error('EDITOR_FILE_OPEN_NOT_UNIQUE');
    await fileOpen.click();
    const editor = page.locator('.monaco-editor:visible').first();
    await editor.waitFor({ state: 'visible', timeout: 20000 });
    await page.waitForFunction(() =>
      [...document.querySelectorAll('.monaco-editor .view-lines')].some((node) => node.textContent?.replace(/\u00a0/g, ' ').includes('fixtureValue = 1;')),
    );
    const firstNavigationObservedMs = performance.now() - firstNavigationStarted;
    const viewLines = async () => {
      lastViewport = await editor.locator('.view-lines').evaluate(readEditorViewportDiagnostic);
      return editorVisualLines(lastViewport);
    };
    const nativeInput = editor.locator('.native-edit-context');
    const input = (await nativeInput.count()) ? nativeInput.first() : editor.locator('textarea.inputarea').first();
    await input.focus();
    mark('editor-real-input-focused');
    await page.keyboard.press('Meta+ArrowDown');
    const endBeforeEdit = await until(async () => {
      const lines = await viewLines();
      if (!lines.some((line) => line.includes('SC08_LINE_0599'))) throw Error('EDITOR_END_NOT_VISIBLE');
      return lines.join('\n').trimEnd();
    }, signal);
    endBeforeEditDiagnostic = { text: endBeforeEdit, geometry: lastViewport };
    await page.keyboard.type('HARNESSUNSAVED');
    mark('editor-unsaved-text-typed');
    await page.waitForFunction(() => [...document.querySelectorAll('.monaco-editor .view-lines')].some((node) => node.textContent?.includes('HARNESSUNSAVED')));
    mark('editor-unsaved-text-observed');
    await viewLines();
    wheelObservation = {
      before: lastViewport,
      target: await editor.evaluate((node) => {
        const target = node.querySelector('.monaco-scrollable-element') ?? node;
        const rect = target.getBoundingClientRect();
        const x = (rect.left + rect.right) / 2,
          y = (rect.top + rect.bottom) / 2;
        return {
          x,
          y,
          bounds: { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom },
          hitClass: document.elementFromPoint(x, y)?.className ?? null,
        };
      }),
    };
    const wheel = await wheelEditorToInterior({
      signal,
      read: async () => editorViewportIndices(await viewLines()),
      act: async () => {
        await page.mouse.move(wheelObservation.target.x, wheelObservation.target.y);
        await page.mouse.wheel(0, -900);
      },
    }).catch((error) => {
      wheelObservation.actions = error.wheelObservations;
      throw error;
    });
    wheelObservation.actions = wheel.observations;
    wheelObservation.after = lastViewport;
    const scrolledBefore = wheel.indices;
    await conversations.click();
    if ((await page.locator('.monaco-editor').count()) !== 1) throw new Error('EDITOR_INSTANCE_NOT_RETAINED_WHILE_HIDDEN');
    await files.click();
    await editor.waitFor({ state: 'visible' });
    const scrolledAfter = await until(async () => {
      const indices = editorViewportIndices(await viewLines());
      assertEditorScrollRetained(scrolledBefore, indices);
      return indices;
    }, signal);
    await input.focus();
    await page.keyboard.press('Meta+ArrowDown');
    await page.waitForFunction(() => [...document.querySelectorAll('.monaco-editor .view-lines')].some((node) => node.textContent?.includes('HARNESSUNSAVED')));
    if (!(await editor.locator('.view-lines').innerText()).includes('HARNESSUNSAVED')) throw new Error('UNSAVED_EDITOR_BUFFER_LOST_ON_HIDE');
    await input.focus();
    mark('editor-hide-restore-retained');
    await page.keyboard.press('Meta+z');
    mark('editor-undo-issued');
    await writeFile(
      path.join(environment.paths.artifacts, 'editor-after-undo.json'),
      JSON.stringify(
        await editor.evaluate((node) => ({
          lines: [...node.querySelectorAll('.view-line')].map((line) => line.textContent),
          active: document.activeElement?.outerHTML?.slice(0, 2000),
          platform: navigator.platform,
        })),
        null,
        2,
      ),
    );
    await assertNativeEditorUndoBuffer({
      page,
      input,
      expected: original,
      signal,
      nonce: `${environment.runId ?? path.basename(environment.root)}-${randomUUID()}`,
      onProof: (proof) => {
        undoBufferProof = proof;
      },
    });
    if ((await readFile(filePath, 'utf8')) !== original) throw new Error('EDITOR_RETENTION_TEST_UNEXPECTED_DISK_WRITE');
    mark('real-monaco-lazy-mount-hidden-buffer-undo-validated');
    return {
      status: 'passed',
      lazyInitialMount: true,
      retainedOnHide: true,
      unsavedContentRetained: true,
      undoPreserved: true,
      undoBufferProof,
      diskUnchanged: true,
      engine: 'packaged-real-Monaco',
      observerCpuMeasured: false,
      scroll: { source: 'native-wheel-and-public-view-lines', before: scrolledBefore, after: scrolledAfter, retained: true },
      fixtureLines: EDITOR_HISTORY_LINES + 1,
      firstNavigationObservedMs,
      latencyScope: 'files-click-through-visible-native-editor-includes-oracle-not-paint',
    };
  } catch (error) {
    await writeFile(
      path.join(environment.paths.artifacts, 'editor-viewport-failure.json'),
      JSON.stringify(
        {
          status: 'failed',
          failure: String(error.message).slice(0, 512),
          ordering: 'visual-top-order-clipped-public-scroll-container',
          endBeforeEditDiagnostic,
          undoBufferProof,
          fileOpenObservation,
          wheelObservation,
          lastViewport,
        },
        null,
        2,
      ),
    );
    throw error;
  }
}
