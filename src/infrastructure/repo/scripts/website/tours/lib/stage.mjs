import { chromium } from '@playwright/test';

export const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms));

const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const easeOut = (t) => 1 - (1 - t) ** 3;

/**
 * Runs in the page before any app code. Installs a synthetic pointer so the recording shows where
 * the "hand" is, and forces the presentation preferences the tours rely on (tool calls visible).
 */
function installStage({ presentation, storage }) {
  const originalGetItem = Storage.prototype.getItem;
  Storage.prototype.getItem = function getItem(key) {
    const value = originalGetItem.call(this, key);
    if (value == null && typeof key === 'string' && key.startsWith('lilka:conversation-presentation:')) return JSON.stringify(presentation);
    return value;
  };
  for (const [key, value] of Object.entries(storage)) {
    try {
      window.localStorage.setItem(key, value);
    } catch {}
  }

  const mount = () => {
    if (document.getElementById('lilka-tour-cursor')) return;
    const cursor = document.createElement('div');
    cursor.id = 'lilka-tour-cursor';
    cursor.innerHTML = `<svg width="22" height="30" viewBox="0 0 22 30" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M3 2.5v22.2l5.4-5.2 3.9 8.6 3.7-1.7-3.8-8.3h7.5z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/>
    </svg>`;
    Object.assign(cursor.style, {
      position: 'fixed',
      left: '0',
      top: '0',
      width: '22px',
      height: '30px',
      pointerEvents: 'none',
      zIndex: '2147483647',
      transform: 'translate(-40px, -40px)',
      filter: 'drop-shadow(0 1px 2px rgba(0,0,0,0.45))',
      transition: 'scale 120ms ease',
      willChange: 'transform',
    });
    const ring = document.createElement('div');
    ring.id = 'lilka-tour-ring';
    Object.assign(ring.style, {
      position: 'fixed',
      left: '0',
      top: '0',
      width: '28px',
      height: '28px',
      marginLeft: '-14px',
      marginTop: '-14px',
      borderRadius: '50%',
      border: '2px solid rgba(255,255,255,0.85)',
      pointerEvents: 'none',
      zIndex: '2147483646',
      opacity: '0',
      transform: 'translate(-40px, -40px) scale(0.4)',
    });
    document.documentElement.append(ring, cursor);
    window.__lilkaTour = {
      x: -40,
      y: -40,
      move(x, y) {
        this.x = x;
        this.y = y;
        cursor.style.transform = `translate(${x - 3}px, ${y - 2}px)`;
      },
      press() {
        cursor.style.scale = '0.86';
      },
      release() {
        cursor.style.scale = '1';
        ring.style.transition = 'none';
        ring.style.opacity = '0.9';
        ring.style.transform = `translate(${this.x}px, ${this.y}px) scale(0.4)`;
        requestAnimationFrame(() => {
          ring.style.transition = 'opacity 420ms ease-out, transform 420ms ease-out';
          ring.style.opacity = '0';
          ring.style.transform = `translate(${this.x}px, ${this.y}px) scale(1.6)`;
        });
      },
    };
  };
  if (document.documentElement) mount();
  else document.addEventListener('DOMContentLoaded', mount, { once: true });
}

/**
 * A stage is a Chromium page with the synthetic cursor and eased helpers for movement, clicks and
 * scrolling. Every action takes real time so the screencast records real transitions.
 */
export async function openStage({ baseUrl, width = 1440, height = 900, scale = 2, storage = {} }) {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: scale,
    colorScheme: 'dark',
    reducedMotion: 'no-preference',
  });
  await context.addInitScript(installStage, { presentation: { mode: 'detailed', showMetrics: false, expansions: {} }, storage });
  const page = await context.newPage();
  const pointer = { x: width * 0.55, y: height * 0.6 };

  const syncCursor = () => page.evaluate(({ x, y }) => window.__lilkaTour?.move(x, y), pointer).catch(() => undefined);

  const stage = {
    page,
    browser,
    pointer,

    async goto(path, { settle = 1200 } = {}) {
      await page.goto(`${baseUrl}${path}`, { waitUntil: 'domcontentloaded' });
      await page.waitForLoadState('networkidle', { timeout: 30_000 }).catch(() => undefined);
      await syncCursor();
      await sleep(settle);
    },

    /** Re-applies the cursor after in-app navigation replaced the document body. */
    async settle(ms = 900) {
      await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => undefined);
      await syncCursor();
      await sleep(ms);
    },

    async moveTo(x, y, { duration = 650 } = {}) {
      const from = { ...pointer };
      const steps = Math.max(8, Math.round(duration / 16));
      for (let step = 1; step <= steps; step += 1) {
        const t = easeInOut(step / steps);
        pointer.x = from.x + (x - from.x) * t;
        pointer.y = from.y + (y - from.y) * t;
        await page.mouse.move(pointer.x, pointer.y);
        await syncCursor();
        await sleep(duration / steps);
      }
    },

    /** Moves to a locator (optionally to a point inside it) and rests there. */
    async hover(locator, { duration = 650, offset = { x: 0.5, y: 0.5 }, rest = 250 } = {}) {
      await locator
        .first()
        .scrollIntoViewIfNeeded()
        .catch(() => undefined);
      const box = await locator.first().boundingBox();
      if (!box) throw new Error(`hover: element not visible (${locator})`);
      await stage.moveTo(box.x + box.width * offset.x, box.y + box.height * offset.y, { duration });
      await sleep(rest);
      return box;
    },

    async click(locator, options = {}) {
      await stage.hover(locator, options);
      await page.evaluate(() => window.__lilkaTour?.press());
      await page.mouse.down();
      await sleep(90);
      await page.mouse.up();
      await page.evaluate(() => window.__lilkaTour?.release());
      await sleep(options.after ?? 500);
    },

    /** Scrolls the nearest scrollable ancestor of `locator` (or the biggest scroller) by `delta` px with easing. */
    async scroll(delta, { duration = 900, within } = {}) {
      const handle = within ? await within.first().elementHandle() : null;
      await page.evaluate(
        async ({ delta, duration, target }) => {
          const scrollers = [...document.querySelectorAll('*')].filter((element) => {
            const style = getComputedStyle(element);
            return /(auto|scroll)/.test(style.overflowY) && element.scrollHeight > element.clientHeight + 40;
          });
          let scroller = null;
          for (let current = target; current && !scroller; current = current.parentElement) {
            if (scrollers.includes(current)) scroller = current;
          }
          if (!scroller) {
            scrollers.sort((a, b) => b.clientHeight * b.clientWidth - a.clientHeight * a.clientWidth);
            scroller = scrollers[0];
          }
          if (!scroller) return;
          const start = scroller.scrollTop;
          const end = Math.max(0, Math.min(scroller.scrollHeight - scroller.clientHeight, start + delta));
          const startedAt = performance.now();
          await new Promise((resolveScroll) => {
            const frame = (now) => {
              const t = Math.min(1, (now - startedAt) / duration);
              const eased = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
              scroller.scrollTop = start + (end - start) * eased;
              if (t < 1) requestAnimationFrame(frame);
              else resolveScroll();
            };
            requestAnimationFrame(frame);
          });
        },
        { delta, duration, target: handle },
      );
      await sleep(120);
    },

    async scrollToTop({ within } = {}) {
      await stage.scroll(-1_000_000, { duration: 1, within });
    },

    /** Drags from the current pointer position by (dx, dy) with easing; used to pan canvases. */
    async drag(dx, dy, { duration = 900 } = {}) {
      const from = { ...pointer };
      await page.evaluate(() => window.__lilkaTour?.press());
      await page.mouse.down();
      const steps = Math.max(10, Math.round(duration / 16));
      for (let step = 1; step <= steps; step += 1) {
        const t = easeOut(step / steps);
        pointer.x = from.x + dx * t;
        pointer.y = from.y + dy * t;
        await page.mouse.move(pointer.x, pointer.y);
        await syncCursor();
        await sleep(duration / steps);
      }
      await page.mouse.up();
      await page.evaluate(() => window.__lilkaTour?.release());
    },

    async type(text, { delay = 38 } = {}) {
      await page.keyboard.type(text, { delay });
    },

    async close() {
      await browser.close().catch(() => undefined);
    },
  };
  return stage;
}
