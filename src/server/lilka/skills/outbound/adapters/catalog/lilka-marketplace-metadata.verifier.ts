import { createHash, createPublicKey, verify } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';

export const PINNED_ROOT_JWK = { crv: 'Ed25519', x: 't7iaXEjw7bGNxtVoJUfb1CmAeX2Dg1Y5eKncSFpXWHE', kty: 'OKP' } as const;
const EnvelopeSchema = z.object({
  signed: z.record(z.string(), z.unknown()),
  signatures: z.array(z.object({ keyid: z.string(), algorithm: z.literal('EdDSA'), signature: z.string() })).min(1),
});

export function digestMarketplaceCatalog(body: string): string {
  return createHash('sha256')
    .update(JSON.stringify(JSON.parse(body)))
    .digest('hex');
}

@Injectable()
export class LilkaMarketplaceMetadataVerifier {
  async verifyCatalog(indexUrl: string, catalogBody: string, previousVersion: number): Promise<number> {
    const base = new URL('../metadata/', indexUrl).toString();
    const [root, snapshot, timestamp] = await Promise.all(
      ['root.json', 'snapshot.json', 'timestamp.json'].map(async (name) =>
        EnvelopeSchema.parse(await (await fetch(`${base}${name}`, { signal: AbortSignal.timeout(15_000) })).json()),
      ),
    );
    this.verifyEnvelope(root, PINNED_ROOT_JWK);
    const rootSigned = root.signed as { expiresAt?: string; keys?: Record<string, JsonWebKey> };
    this.notExpired(rootSigned.expiresAt, 'root');
    const trustedKey = Object.values(rootSigned.keys ?? {})[0];
    if (!trustedKey) throw new Error('Marketplace root contains no trusted key');
    this.verifyEnvelope(snapshot, trustedKey);
    this.verifyEnvelope(timestamp, trustedKey);
    const snapshotSigned = snapshot.signed as { version?: number; expiresAt?: string; catalogs?: Record<string, { sha256?: string; version?: number }> };
    const timestampSigned = timestamp.signed as { snapshotVersion?: number; expiresAt?: string };
    this.notExpired(snapshotSigned.expiresAt, 'snapshot');
    this.notExpired(timestampSigned.expiresAt, 'timestamp');
    const version = Number(snapshotSigned.version ?? 0);
    if (version < previousVersion) throw new Error('Marketplace metadata downgrade rejected');
    if (timestampSigned.snapshotVersion !== version) throw new Error('Marketplace timestamp does not reference the current snapshot');
    const name = indexUrl.endsWith('/skills.json') ? 'skills' : 'index';
    const expected = snapshotSigned.catalogs?.[name]?.sha256;
    // Publisher digests the deterministic JSON representation, not transport
    // whitespace (GitHub raw responses may add a trailing newline).
    const actual = digestMarketplaceCatalog(catalogBody);
    if (!expected || expected !== actual) throw new Error(`Marketplace ${name} digest mismatch`);
    return version;
  }

  private verifyEnvelope(envelope: z.infer<typeof EnvelopeSchema>, jwk: JsonWebKey): void {
    const signature = envelope.signatures[0];
    if (
      !signature ||
      !verify(null, Buffer.from(JSON.stringify(envelope.signed)), createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(signature.signature, 'base64url'))
    )
      throw new Error('Marketplace metadata signature is invalid');
  }
  private notExpired(value: string | undefined, name: string): void {
    const expiration = typeof value === 'string' ? Date.parse(value) : Number.NaN;
    if (!Number.isFinite(expiration) || expiration <= Date.now()) throw new Error(`Marketplace ${name} metadata is expired or invalid`);
  }
}
