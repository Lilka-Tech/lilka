import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createGuestLifecycleFixture } from '../fixtures/browser-pages/index.mjs';
import { configureGuestDownloadContext, GuestDownloadCapabilityError } from './guest-download-context.mjs';

async function until(check, signal, label, timeout = 15000) {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) {
    signal?.throwIfAborted();
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      last = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`GUEST_LIFECYCLE_DEADLINE:${label}`, { cause: last });
}
async function snapshot(page) {
  return page.evaluate(() =>
    [...document.querySelectorAll('[data-work-surface="browser"] webview')].map((node) => ({
      id: node.getWebContentsId(),
      url: node.getURL(),
      protection: node.parentElement?.getAttribute('data-guest-protection'),
      visible: getComputedStyle(node.parentElement).display !== 'none',
    })),
  );
}
async function guestEval(page, url, code) {
  return page.evaluate(
    async ({ url, code }) => {
      const guest = [...document.querySelectorAll('webview')].find((node) => node.getURL() === url);
      if (!guest) throw new Error('FIXTURE_GUEST_MISSING');
      return guest.executeJavaScript(code);
    },
    { url, code },
  );
}

/** Opt-in packaged SC09/SC31. Real guest documents/UI and trusted main lifecycle oracle. */
export async function verifyGuestLifecycle({ page, quality, environment, signal, mark = () => {} }, { download = true, audio = true } = {}) {
  const scope = quality.fixtureScope;
  if (!scope?.projectId) throw new Error('GUEST_FIXTURE_PROJECT_REQUIRED');
  const fixture = await createGuestLifecycleFixture();
  const key = `lilka:work-browser-tabs:project:${scope.projectId}`;
  const previous = await page.evaluate((key) => localStorage.getItem(key), key);
  const observations = [],
    createdIds = new Set();
  let cId;
  let downloadCoverage = { status: 'not-requested' },
    audioCoverage = { status: 'not-requested' };
  const abort = () => {
    void fixture.close();
  };
  signal?.addEventListener('abort', abort, { once: true });
  const record = async (label) => {
    const rows = await snapshot(page);
    for (const row of rows) createdIds.add(row.id);
    observations.push({ label, rows });
    return rows;
  };
  const browser = page.locator('.lk-work-aux-segment[data-view="browser"] button').first();
  const select = async (name) => {
    await page.locator(`[role="tab"][title="HARNESS_GUEST_${name}"]`).click();
    await until(
      async () => {
        const rows = await snapshot(page);
        return rows.some((row) => row.url === `${fixture.origin}/${name}` && row.visible && row.protection === 'clean');
      },
      signal,
      `clean-${name}`,
    );
    await record(`select-${name}`);
  };
  try {
    await page.evaluate(() => {
      location.hash = '#/projects';
    });
    await until(async () => (await page.locator('webview').count()) === 0, signal, 'initial-unmounted');
    await page.evaluate(
      ({ key, origin }) =>
        localStorage.setItem(
          key,
          JSON.stringify({
            tabs: ['A', 'B', 'C', 'D'].map((name) => ({ id: `fixture-${name}`, url: `${origin}/${name}`, title: `HARNESS_GUEST_${name}` })),
            activeTabId: 'fixture-C',
          }),
        ),
      { key, origin: fixture.origin },
    );
    await page.evaluate((route) => {
      location.hash = route;
    }, `#/projects/${scope.projectId}/work`);
    await browser.waitFor({ state: 'visible' });
    await browser.click();
    await until(
      async () => {
        const rows = await snapshot(page);
        return rows.length === 1 && rows[0].url === `${fixture.origin}/C` && rows[0].protection === 'clean';
      },
      signal,
      'active-only-restoration',
    );
    await record('restore-active-C-only');
    for (const name of ['A', 'B', 'D']) await select(name);
    await until(
      async () => {
        const rows = await snapshot(page);
        return rows.length === 3 && !rows.some((row) => row.url === `${fixture.origin}/C`);
      },
      signal,
      'four-clean-cap-three',
    );
    await select('C');
    cId = (await snapshot(page)).find((row) => row.url === `${fixture.origin}/C`).id;
    await page.evaluate((url) => {
      const guest = [...document.querySelectorAll('webview')].find((node) => node.getURL() === url);
      guest.focus();
    }, `${fixture.origin}/C`);
    await guestEval(page, `${fixture.origin}/C`, "document.querySelector('#draft').focus()");
    await page.keyboard.type('SYNTHETIC_UNSAVED_DRAFT');
    await until(
      async () => {
        const rows = await snapshot(page);
        return rows.find((row) => row.id === cId)?.protection === 'unsaved-form';
      },
      signal,
      'trusted-dirty',
    );
    for (const name of ['A', 'B', 'D']) await select(name);
    const protectedRows = await record('dirty-C-retained-with-three-clean');
    if (protectedRows.length !== 4 || !protectedRows.some((row) => row.id === cId)) throw new Error('DIRTY_GUEST_EVICTED_OR_CLEAN_CAP_EXCEEDED');
    if ((await guestEval(page, `${fixture.origin}/C`, "document.querySelector('#draft').value")) !== 'SYNTHETIC_UNSAVED_DRAFT')
      throw new Error('UNSAVED_GUEST_VALUE_LOST');
    // Same-document navigation must not recreate guests or clear dirty protection.
    for (let n = 0; n < 3; n++) await guestEval(page, `${fixture.origin}/C${n ? `#fixture-${n - 1}` : ''}`, `location.hash='fixture-${n}'`);
    const afterHash = await snapshot(page);
    if (!afterHash.some((row) => row.id === cId && row.protection === 'unsaved-form')) throw new Error('HASH_NAVIGATION_LOST_GUEST_PROTECTION');
    for (let n = 0; n < 3; n++) {
      await page.locator('.lk-work-aux-segment[data-view="conversations"] button').first().click();
      await browser.click();
    }
    if (!(await snapshot(page)).some((row) => row.id === cId)) throw new Error('GUEST_IDENTITY_LOST_WHILE_SURFACE_HIDDEN');
    mark('guest-clean-cap-dirty-hash-and-hidden-retention-validated');

    // Optional native capabilities are reported separately, never substituted by synthetic protection state.
    if (download) {
      let cdp, configuration;
      const active = (await snapshot(page)).find((row) => row.visible);
      try {
        try {
          if (typeof page.context().newCDPSession !== 'function') throw new GuestDownloadCapabilityError('CDP_SESSION_CAPABILITY_UNAVAILABLE');
          cdp = await page.context().newCDPSession(page);
          configuration = await configureGuestDownloadContext(cdp, { url: active.url, downloadPath: environment.paths.artifacts });
          downloadCoverage = { status: 'configured', context: configuration.evidence };
        } catch (error) {
          if (!(error instanceof GuestDownloadCapabilityError)) throw error;
          downloadCoverage = {
            status: 'unavailable',
            requiredDownloadGate: 'pending',
            reason: error.message,
            ...(error.evidence ? { context: error.evidence } : {}),
          };
        }
        if (configuration) {
          await guestEval(page, active.url, "document.querySelector('#download').click()");
          await until(() => fixture.snapshot().downloads === 1, signal, 'real-download-request');
          await until(
            () => page.evaluate(async (id) => (await window.electronAPI.getWorkBrowserGuestProtection(id))?.downloads === 1, active.id),
            signal,
            'trusted-download-protection',
          );
          fixture.releaseDownloads();
          await until(
            () => page.evaluate(async (id) => (await window.electronAPI.getWorkBrowserGuestProtection(id))?.downloads === 0, active.id),
            signal,
            'download-completed',
          );
          downloadCoverage = { status: 'passed', heldDownloadProtected: true, completionReleased: true, context: configuration.evidence };
        }
      } catch (error) {
        downloadCoverage = { ...downloadCoverage, status: 'failed', failure: error.message };
        throw error;
      } finally {
        try {
          await configuration?.close();
        } finally {
          await cdp?.detach();
        }
      }
    }
    if (audio) {
      const active = (await snapshot(page)).find((row) => row.visible);
      let playing = false;
      try {
        try {
          await guestEval(page, active.url, "document.querySelector('#tone').play().then(()=>true)");
          playing = true;
        } catch (error) {
          audioCoverage = { status: 'unavailable', reason: `MEDIA_PLAY_POLICY:${error.message}` };
        }
        if (playing) {
          await until(
            () => page.evaluate(async (id) => (await window.electronAPI.getWorkBrowserGuestProtection(id))?.audible === true, active.id),
            signal,
            'native-audio-protection',
            3000,
          );
          audioCoverage = { status: 'passed', realMediaProtection: true };
        }
      } finally {
        await guestEval(page, active.url, "document.querySelector('#tone').pause()");
        if (playing) {
          try {
            await until(
              () => page.evaluate(async (id) => (await window.electronAPI.getWorkBrowserGuestProtection(id))?.audible === false, active.id),
              signal,
              'native-audio-protection-released',
              5000,
            );
            audioCoverage = { ...audioCoverage, pauseReleasedProtection: true };
          } catch (error) {
            audioCoverage = { ...audioCoverage, status: 'failed', pauseReleasedProtection: false, failure: error.message };
            throw error;
          }
        }
      }
    }
    // Full hash-route cycles intentionally exercise the existing route teardown boundary.
    // They do not claim unsaved guest preservation across a project-route unmount.
    for (let cycle = 0; cycle < 3; cycle++) {
      const oldIds = (await snapshot(page)).map((row) => row.id);
      await page.evaluate(() => {
        location.hash = '#/projects';
      });
      await until(async () => (await page.locator('webview').count()) === 0, signal, `route-unmount-${cycle}`);
      await until(
        () =>
          page.evaluate(
            async (ids) => (await Promise.all(ids.map((id) => window.electronAPI.getWorkBrowserGuestProtection(id)))).every((value) => value === null),
            oldIds,
          ),
        signal,
        `route-registry-cleanup-${cycle}`,
      );
      await page.evaluate((route) => {
        location.hash = route;
      }, `#/projects/${scope.projectId}/work`);
      await browser.waitFor({ state: 'visible' });
      await browser.click();
      await until(
        async () => {
          const rows = await snapshot(page);
          return rows.length === 1 && rows[0].url === `${fixture.origin}/D` && rows[0].protection === 'clean';
        },
        signal,
        `route-active-only-restore-${cycle}`,
      );
      await record(`route-cycle-${cycle}`);
    }
    await page.evaluate(() => {
      location.hash = '#/projects';
    });
    await until(async () => (await page.locator('webview').count()) === 0, signal, 'route-guest-cleanup');
    await until(
      () =>
        page.evaluate(
          async (ids) => (await Promise.all(ids.map((id) => window.electronAPI.getWorkBrowserGuestProtection(id)))).every((value) => value === null),
          [...createdIds],
        ),
      signal,
      'main-registry-cleanup',
    );
    return {
      status: 'passed',
      statusScope: 'core-guest-lifecycle',
      requiredGates: { nativeDownloadCompletion: download ? (downloadCoverage.status === 'passed' ? 'passed' : 'pending') : 'not-requested' },
      coveredTraits: [
        'active-only-restoration',
        'clean-resident-cap',
        'dirty-retention',
        'hash-navigation',
        'surface-hide',
        'route-cleanup',
        ...(audioCoverage.status === 'passed' ? ['native-audio'] : []),
        ...(downloadCoverage.status === 'passed' ? ['native-download-completion'] : []),
      ],
      restorationActiveOnly: true,
      cleanResidentCap: 3,
      dirtyGuestRetained: true,
      hashNavigationRepetitions: 3,
      hiddenSurfaceRepetitions: 3,
      fullHashRouteCleanupRepetitions: 3,
      download: downloadCoverage,
      audio: audioCoverage,
      cleanup: { domGuests: 0, mainRegistryOldIds: 0 },
      observations,
    };
  } finally {
    signal?.removeEventListener('abort', abort);
    fixture.releaseDownloads();
    await page
      .evaluate(() => {
        location.hash = '#/projects';
      })
      .catch(() => {});
    await page
      .evaluate(
        ({ key, previous }) => {
          if (previous === null) localStorage.removeItem(key);
          else localStorage.setItem(key, previous);
        },
        { key, previous },
      )
      .catch(() => {});
    await fixture.close();
    await writeFile(
      path.join(environment.paths.artifacts, 'guest-lifecycle-fixture.json'),
      JSON.stringify({ fixture: fixture.snapshot(), observations, download: downloadCoverage, audio: audioCoverage }, null, 2),
    );
  }
}
