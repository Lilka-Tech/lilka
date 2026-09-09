import JSZip from 'jszip';
import { t as uiText } from '@/client/lilka/i18n';
import type { MarketItem } from './types';

type ApiRequest = (path: string, init?: RequestInit) => Promise<unknown>;

export function consumeCancelledMarketplaceCheckout(): boolean {
  const url = new URL(window.location.href);
  if (url.searchParams.get('marketplaceCheckout') !== 'cancelled') return false;
  window.localStorage.removeItem('lilka:pending-marketplace-install');
  url.searchParams.delete('marketplaceCheckout');
  window.history.replaceState(window.history.state, '', url);
  return true;
}

export async function installPaidMarketplaceTool(input: {
  item: MarketItem;
  projectId: string;
  request: ApiRequest;
  saveTool: (input: { projectId: string; artifact: Record<string, unknown>; approve: false }) => Promise<unknown>;
  savePack: (input: { projectId: string; artifact: Record<string, unknown> }) => Promise<unknown>;
}): Promise<'installed' | 'checkout'> {
  const listingId = input.item.paidListingVersionId;
  const expectedDigest = input.item.paidDigest;
  if (!listingId || !expectedDigest) throw new Error(uiText('console.the.selected.paid.version.is.incomplete.d55a8d'));
  const purchases = (await input.request('/v1/marketplace/purchases')) as Array<{
    id: string;
    listingVersionId: string;
    status: string;
  }>;
  const purchase = purchases.find((item) => item.listingVersionId === listingId && item.status === 'paid');
  if (!purchase) {
    const order = (await input.request('/v1/marketplace/orders', {
      method: 'POST',
      headers: { 'idempotency-key': crypto.randomUUID() },
      body: JSON.stringify({ listingVersionId: listingId }),
    })) as { id: string };
    const returnUrl = new URL(window.location.href);
    returnUrl.searchParams.set('marketplaceCheckout', 'success');
    const cancelUrl = new URL(window.location.href);
    cancelUrl.searchParams.set('marketplaceCheckout', 'cancelled');
    const pending = JSON.stringify({ listingId, projectId: input.projectId });
    localStorage.setItem('lilka:pending-marketplace-install', pending);
    try {
      const checkout = (await input.request(`/v1/marketplace/orders/${order.id}/checkout`, {
        method: 'POST',
        body: JSON.stringify({
          successUrl: returnUrl.toString(),
          cancelUrl: cancelUrl.toString(),
        }),
      })) as { url: string };
      window.location.assign(checkout.url);
      return 'checkout';
    } catch (error) {
      if (localStorage.getItem('lilka:pending-marketplace-install') === pending) {
        localStorage.removeItem('lilka:pending-marketplace-install');
      }
      throw error;
    }
  }

  const ticket = (await input.request(`/v1/marketplace/packages/${listingId}/download-ticket`, { method: 'POST', body: JSON.stringify({}) })) as {
    ticketId: string;
    token: string;
  };
  const redeemed = (await input.request('/v1/marketplace/download-tickets/redeem', {
    method: 'POST',
    body: JSON.stringify({ token: ticket.token }),
  })) as { url: string; digest: string };
  const response = await fetch(String(redeemed.url));
  if (!response.ok) throw new Error(uiText('console.failed.to.download.the.paid.package.29d356'));
  const archive = await response.arrayBuffer();
  const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', archive))].map((value) => value.toString(16).padStart(2, '0')).join('');
  if (digest !== expectedDigest || digest !== String(redeemed.digest)) throw new Error(uiText('console.the.paid.package.sha.256.does.not.match.a0e960'));
  const zip = await JSZip.loadAsync(archive, { checkCRC32: true });
  const entry = zip.file('package.json') ?? zip.file('tool.json') ?? zip.file('tool-pack.json');
  if (!entry) throw new Error(uiText('console.the.paid.package.has.no.supported.manifest.8ccf49'));
  const manifest = JSON.parse(await entry.async('text')) as Record<string, unknown>;
  const definition = manifest.artifact && typeof manifest.artifact === 'object' ? (manifest.artifact as Record<string, unknown>) : manifest;
  const source = {
    type: 'marketplace',
    catalog: 'paid',
    listingId,
    digest,
  };
  if (input.item.type === 'tool') {
    await input.saveTool({
      projectId: input.projectId,
      artifact: { ...definition, source },
      approve: false,
    });
  } else {
    const tools = Array.isArray(definition.tools) ? definition.tools.map((tool) => ({ ...(tool as object), source })) : [];
    await input.savePack({
      projectId: input.projectId,
      artifact: { ...definition, tools },
    });
  }
  await input.request(`/v1/marketplace/download-tickets/${ticket.ticketId}/complete`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
  localStorage.removeItem('lilka:pending-marketplace-install');
  return 'installed';
}
