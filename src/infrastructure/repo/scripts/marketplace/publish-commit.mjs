import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { CATALOG_NAMES, CATALOG_REPOSITORY, CATALOG_ROOT, ENTRIES_ROOT, METADATA_ROOT } from './config.mjs';

const token = process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN ?? process.env.LILKA_MARKETPLACE_APP_TOKEN;
const expectedHeadOid = process.env.CATALOG_HEAD_SHA ?? process.env.GITHUB_SHA;
const repository = process.env.GITHUB_REPOSITORY ?? CATALOG_REPOSITORY;
const branch = process.env.CATALOG_BRANCH ?? process.env.GITHUB_REF_NAME ?? 'main';
if (!token) throw new Error('GITHUB_TOKEN, GH_TOKEN or LILKA_MARKETPLACE_APP_TOKEN is required');
if (!expectedHeadOid) throw new Error('CATALOG_HEAD_SHA or GITHUB_SHA is required');

const paths = [
  ...CATALOG_NAMES.map((name) => `${CATALOG_ROOT}/${name}.json`),
  ...(await readdir(join(process.cwd(), ENTRIES_ROOT))).filter((name) => name.endsWith('.json')).map((name) => `${ENTRIES_ROOT}/${name}`),
  ...[`${METADATA_ROOT}/root.json`, `${METADATA_ROOT}/snapshot.json`, `${METADATA_ROOT}/timestamp.json`],
];
const additions = await Promise.all(
  paths.map(async (path) => ({
    path,
    contents: (await readFile(join(process.cwd(), path))).toString('base64'),
  })),
);

const query = `
  mutation PublishMarketplaceMetadata($input: CreateCommitOnBranchInput!) {
    createCommitOnBranch(input: $input) {
      commit { oid url }
    }
  }
`;
const response = await fetch('https://api.github.com/graphql', {
  method: 'POST',
  headers: {
    accept: 'application/vnd.github+json',
    authorization: `Bearer ${token}`,
    'content-type': 'application/json',
    'user-agent': 'lilka-marketplace-publisher',
    'x-github-api-version': '2022-11-28',
  },
  body: JSON.stringify({
    query,
    variables: {
      input: {
        branch: { repositoryNameWithOwner: repository, branchName: branch },
        expectedHeadOid,
        message: { headline: 'chore(catalog): publish signed metadata' },
        fileChanges: { additions },
      },
    },
  }),
});
const body = await response.json();
if (!response.ok || body.errors?.length) throw new Error(`GitHub publication failed: ${JSON.stringify(body.errors ?? body)}`);
console.log(`Published ${body.data.createCommitOnBranch.commit.oid}`);
