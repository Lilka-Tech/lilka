/** Run inside API candidate with mounted artifact store. Outputs checksums/counts only. */
const { DataSource } = require('typeorm');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const assert = require('node:assert/strict');
(async () => {
  const directory = process.env.CLOUD_FIXTURE_OUTPUT || '/validation';
  const label = process.env.CLOUD_FIXTURE_RUN_LABEL || 'primary';
  if (!/^[a-z][a-z0-9-]{0,39}$/.test(label)) throw Error('Invalid fixture label');
  const plan = JSON.parse(readFileSync(join(directory, 'fixture-plan.json'), 'utf8'));
  const sentinel = JSON.parse(readFileSync(join(directory, `e2e-run-${label}.json`), 'utf8'));
  assert.equal(plan.fixture, true);
  assert.equal(sentinel.deploymentId, plan.ids.deployment);
  const db = await new DataSource({
    type: 'postgres',
    url: process.env.DATABASE_URL,
    ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : false,
  }).initialize();
  try {
    const rows = await db.query('SELECT name,"objectKey",checksum,size FROM cloud_run_artifact WHERE "runId"=$1 AND "tenantId"=$2', [
      sentinel.runId,
      plan.tenantId,
    ]);
    assert.ok(rows.length > 0);
    const evidence = [];
    for (const row of rows) {
      assert.ok(row.objectKey.startsWith(`${plan.tenantId}/${sentinel.runId}/`));
      const filename = join(process.env.CLOUD_ARTIFACT_PATH, createHash('sha256').update(row.objectKey).digest('hex'));
      const bytes = readFileSync(filename),
        checksum = `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
      assert.equal(checksum, row.checksum);
      assert.equal(bytes.length, Number(row.size));
      const text = bytes.toString('utf8');
      for (const key of ['API_JWT_SECRET', 'CLOUD_VAULT_MASTER_KEY', 'CLOUD_ARTIFACT_SIGNING_KEY', 'CLOUD_FIXTURE_MODEL_SECRET']) {
        const secret = process.env[key];
        if (secret && secret.length >= 8) assert.equal(text.includes(secret), false, `Artifact leaked ${key}`);
      }
      const result = JSON.parse(text);
      assert.ok(Array.isArray(result.trace));
      assert.ok(text.includes(plan.marker));
      evidence.push({
        name: row.name,
        checksum,
        bytes: bytes.length,
        traceCount: result.trace.length,
        markerFound: true,
        configuredSecretsAbsent: true,
      });
    }
    console.log(
      JSON.stringify({
        runId: sentinel.runId,
        actualDiskBytesVerified: true,
        artifacts: evidence,
      }),
    );
  } finally {
    await db.destroy();
  }
})().catch(() => {
  console.error('Artifact integrity/redaction validation failed');
  process.exitCode = 1;
});
