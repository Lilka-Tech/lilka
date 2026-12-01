/** Offline operational preparation. Run inside the old API container as root with /stage mounted.
 * Inputs are docker inspect JSON, never CLI env arguments. Does not call Docker or deploy.
 */
import { randomBytes } from 'node:crypto';
import { chmod, chown, mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const stage = resolve(process.env.CLOUD_SETUP_STAGE ?? '/stage');
if (stage === '/' || !stage.startsWith('/')) throw new Error('Dedicated absolute stage required');
async function inspect(filename: string) {
  const value = JSON.parse(await readFile(filename, 'utf8'));
  const row = Array.isArray(value) ? value[0] : value;
  const entries = Array.isArray(row) ? row : (row?.Config?.Env ?? row?.Env);
  if (!Array.isArray(entries) || entries.some((item: unknown) => typeof item !== 'string')) throw new Error('Invalid private inspect input');
  const result: Record<string, string> = {};
  for (const entry of entries) {
    const separator = entry.indexOf('=');
    if (separator < 1) continue;
    const key = entry.slice(0, separator);
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) throw new Error('Invalid environment key');
    result[key] = entry.slice(separator + 1);
  }
  return result;
}
async function privateWrite(path: string, value: string) {
  await writeFile(path, value, { mode: 0o600 });
  await chmod(path, 0o600);
}
// Compose dotenv: single quotes preserve dollar signs; reject multiline to avoid malformed env files.
function dotenv(values: Record<string, string>) {
  return (
    Object.entries(values)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, value]) => {
        if (/[\r\n\0]/.test(value)) throw new Error(`Multiline environment value requires manual preservation: ${key}`);
        return `${key}='${value.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`;
      })
      .join('\n') + '\n'
  );
}
await mkdir(stage, { recursive: true, mode: 0o700 });
const api = await inspect(`${stage}/api-inspect.private.json`);
const runner = await inspect(`${stage}/runner-inspect.private.json`);
const generatedPath = `${stage}/cloud-keys.private.json`;
let saved: Record<string, string> = {};
try {
  saved = JSON.parse(await readFile(generatedPath, 'utf8'));
} catch (error: any) {
  if (error.code !== 'ENOENT') throw error;
}
const generated: Record<string, string> = {};
for (const key of ['CLOUD_ARTIFACT_SIGNING_KEY', 'CLOUD_VAULT_MASTER_KEY']) {
  const value = api[key] || runner[key] || saved[key] || randomBytes(32).toString('base64');
  if ((api[key] && runner[key] && api[key] !== runner[key]) || Buffer.from(value, 'base64').length !== 32)
    throw new Error(`Invalid or conflicting ${key}; refusing rotation`);
  generated[key] = value;
}
await privateWrite(generatedPath, JSON.stringify(generated));
await privateWrite(`${stage}/runtime-preserved.env`, dotenv(api));
await privateWrite(`${stage}/runner-preserved.env`, dotenv(runner));
await privateWrite(`${stage}/runtime-preserved.private.json`, JSON.stringify({ api, runner }));
const paths = {
  CLOUD_ARTIFACT_PATH: '/app/cloud-artifacts',
  CLOUD_VAULT_PATH: '/app/cloud-vault',
};
const apiCandidate = {
  ...api,
  ...generated,
  ...paths,
  CLOUD_MULTI_TENANT_EXECUTION_ENABLED: 'false',
};
const runnerAllowed = ['PATH', 'NODE_ENV', 'TZ', 'DATABASE_SSL', 'RUNNER_DATABASE_URL', 'RUNNER_PORT', 'RUNNER_ID', 'REDIS_URL', 'CLOUD_REDIS_URL'];
const runnerCandidate: Record<string, string> = Object.fromEntries(runnerAllowed.filter((key) => runner[key] !== undefined).map((key) => [key, runner[key]!]));
if (!runnerCandidate.RUNNER_DATABASE_URL) throw new Error('Dedicated existing RUNNER_DATABASE_URL required');
Object.assign(runnerCandidate, generated, paths, {
  RUNNER_EXECUTION_MODE: 'harness',
  CLOUD_MULTI_TENANT_EXECUTION_ENABLED: 'false',
  RUNNER_TRUSTED_TENANT_IDS: '',
  RUNNER_TRUSTED_ARTIFACT_DIGESTS: '',
});
await privateWrite(`${stage}/api.candidate.env`, dotenv(apiCandidate));
await privateWrite(`${stage}/runner.candidate.env`, dotenv(runnerCandidate));
await privateWrite(`${stage}/candidate-environment.private.json`, JSON.stringify({ api: apiCandidate, runner: runnerCandidate }));
// Only these newly dedicated dirs; never recursively chown arbitrary deployment data.
for (const name of ['cloud-artifacts', 'cloud-vault', 'fixture-data']) {
  const directory = `${stage}/${name}`;
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await chmod(directory, 0o700);
  await chown(directory, 10001, 10001);
}
await writeFile(
  `${stage}/api.candidate.Dockerfile`,
  'FROM lilka-api:6db29607\nUSER root\nWORKDIR /app\nCOPY --chown=10001:10001 candidate/api/main.js candidate/api/migrate.js candidate/api/cloud-api-validation-bootstrap.js ./dist/\nUSER 10001:10001\nCMD ["bun","run","dist/main.js"]\n',
);
await writeFile(
  `${stage}/runner.candidate.Dockerfile`,
  'FROM lilka-runner:0c8a0ad0\nUSER root\nWORKDIR /app\nCOPY --chown=10001:10001 candidate/runner/main.js ./dist/main.js\nUSER 10001:10001\nCMD ["bun","run","dist/main.js"]\n',
);
console.log(
  JSON.stringify({
    prepared: true,
    deployed: false,
    stage,
    keysPrinted: false,
    fixtureUid: 10001,
    trustConfigured: false,
    runnerPortPublished: false,
  }),
);
