import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

// GitHub retains job logs independently of the Actions artifact-upload quota.
// The base64 envelope is recoverable byte-for-byte from the downloaded job log.
export function encodeSbom(bytes) {
  const document = JSON.parse(bytes.toString('utf8'));
  if (document.bomFormat !== 'CycloneDX' || !Array.isArray(document.components) || document.components.length === 0) {
    throw new Error('Expected a non-empty CycloneDX SBOM');
  }
  return {
    sha256: createHash('sha256').update(bytes).digest('hex'),
    components: document.components.length,
    encoded: gzipSync(bytes).toString('base64'),
  };
}

if (import.meta.main) {
  const file = process.argv[2];
  if (!file) throw new Error('Usage: bun src/infrastructure/repo/scripts/publish-ci-sbom.mjs <sbom.json>');
  const { sha256, components, encoded } = encodeSbom(readFileSync(file));
  console.log(`CycloneDX SBOM: ${components} components; SHA-256 ${sha256}`);
  console.log('LILKA_SBOM_GZIP_BASE64_BEGIN');
  for (let offset = 0; offset < encoded.length; offset += 76) console.log(encoded.slice(offset, offset + 76));
  console.log('LILKA_SBOM_GZIP_BASE64_END');
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `## Cloud SBOM\n\nCycloneDX: ${components} components. SHA-256: \`${sha256}\`.\n\n` +
        'The complete SBOM is retained in the **Publish SBOM in job logs** step, for the workflow log retention period. ' +
        "Download that step's log, take the base64 payload between `LILKA_SBOM_GZIP_BASE64_BEGIN` and `LILKA_SBOM_GZIP_BASE64_END` " +
        '(remove any GitHub timestamp prefixes), decode base64 and gunzip it to recover `cloud-sbom.json`. Verify its SHA-256 against the value above.\n',
    );
  }
}
