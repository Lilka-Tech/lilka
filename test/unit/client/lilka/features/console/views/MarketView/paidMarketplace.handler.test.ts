import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { Window } from 'happy-dom';
import { consumeLoginReturnPath } from '@/client/lilka/features/account/login-return-path';
import {
  beginLoginGatedPurchase,
  clearPendingMarketplaceInstall,
  consumeCancelledMarketplaceCheckout,
  installPaidMarketplaceTool,
  readPendingMarketplaceInstall,
} from '@/client/lilka/features/console/views/MarketView/paidMarketplace.handler';
import type { MarketItem } from '@/client/lilka/features/console/views/MarketView/types';

const key = 'lilka:pending-marketplace-install';
const returnKey = 'lilka:login-return-path';
const previousWindow = globalThis.window;
const previousStorage = globalThis.localStorage;
let browser: Window;
beforeEach(() => {
  browser = new Window({ url: 'http://localhost/marketplace?category=tools&marketplaceCheckout=cancelled#detail' });
  Object.assign(globalThis, { window: browser, localStorage: browser.localStorage });
});
afterEach(() => {
  Object.assign(globalThis, { window: previousWindow, localStorage: previousStorage });
});

describe('Marketplace checkout return', () => {
  it('consumes cancellation once without discarding unrelated URL, history or storage', () => {
    browser.history.replaceState({ projectId: 'project-a' }, '', browser.location.href);
    browser.localStorage.setItem(key, JSON.stringify({ listingId: 'listing-a', projectId: 'project-a' }));
    browser.localStorage.setItem('unrelated', 'preserved');
    expect(consumeCancelledMarketplaceCheckout()).toBe(true);
    expect(browser.localStorage.getItem(key)).toBeNull();
    expect(browser.localStorage.getItem('unrelated')).toBe('preserved');
    expect(browser.location.href).toBe('http://localhost/marketplace?category=tools#detail');
    expect(browser.history.state).toEqual({ projectId: 'project-a' });
    expect(consumeCancelledMarketplaceCheckout()).toBe(false);
  });

  it('preserves pending success for the existing explicit resume flow', () => {
    browser.history.replaceState(null, '', '/marketplace?marketplaceCheckout=success');
    browser.localStorage.setItem(key, 'pending');
    expect(consumeCancelledMarketplaceCheckout()).toBe(false);
    expect(browser.localStorage.getItem(key)).toBe('pending');
    expect(browser.location.search).toBe('?marketplaceCheckout=success');
  });

  for (const replaced of [false, true])
    it(`cleans a failed checkout intent without removing a newer attempt (${replaced})`, async () => {
      const failure = new Error('Owned checkout unavailable');
      const requests: string[] = [];
      let writes = 0;
      const item = { paidListingVersionId: 'listing-a', paidDigest: 'digest-a' } as MarketItem;
      await expect(
        installPaidMarketplaceTool({
          item,
          projectId: 'project-a',
          request: async (path) => {
            requests.push(path);
            if (path.endsWith('/purchases')) return [];
            if (path.endsWith('/orders')) return { id: 'order-a' };
            expect(JSON.parse(browser.localStorage.getItem(key)!)).toEqual({ listingId: 'listing-a', projectId: 'project-a' });
            if (replaced) browser.localStorage.setItem(key, 'newer-attempt');
            throw failure;
          },
          saveTool: async () => {
            writes++;
          },
          savePack: async () => {
            writes++;
          },
        }),
      ).rejects.toBe(failure);
      expect(requests).toEqual(['/v1/marketplace/purchases', '/v1/marketplace/orders', '/v1/marketplace/orders/order-a/checkout']);
      expect(writes).toBe(0);
      expect(browser.localStorage.getItem(key)).toBe(replaced ? 'newer-attempt' : null);
    });
});

describe('Login-gated purchase', () => {
  it('persists the pending install and the return path when starting a gated purchase', () => {
    browser.history.replaceState(null, '', '/marketplace?category=tools#listing-a');
    beginLoginGatedPurchase({ listingId: 'listing-a', projectId: 'project-a' });
    expect(JSON.parse(browser.localStorage.getItem(key)!)).toEqual({ listingId: 'listing-a', projectId: 'project-a' });
    expect(browser.localStorage.getItem(returnKey)).toBe('/marketplace?category=tools#listing-a');
  });

  it('reads a valid pending install and rejects malformed data', () => {
    browser.localStorage.setItem(key, JSON.stringify({ listingId: 'listing-a', projectId: 'project-a' }));
    expect(readPendingMarketplaceInstall()).toEqual({ listingId: 'listing-a', projectId: 'project-a' });

    browser.localStorage.setItem(key, JSON.stringify({ listingId: 'listing-a' }));
    expect(readPendingMarketplaceInstall()).toBeNull();
    expect(browser.localStorage.getItem(key)).toBeNull();

    browser.localStorage.setItem(key, 'not-json');
    expect(readPendingMarketplaceInstall()).toBeNull();
    expect(browser.localStorage.getItem(key)).toBeNull();
  });

  it('clears the pending install on demand', () => {
    browser.localStorage.setItem(key, JSON.stringify({ listingId: 'listing-a', projectId: 'project-a' }));
    clearPendingMarketplaceInstall();
    expect(browser.localStorage.getItem(key)).toBeNull();
  });

  it('consumes the login return path once and only honors in-app paths', () => {
    browser.localStorage.setItem(returnKey, '/marketplace?category=tools#listing-a');
    expect(consumeLoginReturnPath()).toBe('/marketplace?category=tools#listing-a');
    expect(browser.localStorage.getItem(returnKey)).toBeNull();
    expect(consumeLoginReturnPath()).toBeNull();

    browser.localStorage.setItem(returnKey, 'https://evil.example/phish');
    expect(consumeLoginReturnPath()).toBeNull();
    expect(browser.localStorage.getItem(returnKey)).toBeNull();
  });
});
