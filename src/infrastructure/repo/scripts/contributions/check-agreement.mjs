import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';
import { evaluateContributors } from './agreement-policy.mjs';
import { collectPullRequestCommits } from './pull-request-commits.mjs';

const policy = JSON.parse(readFileSync(new URL('./policy.json', import.meta.url), 'utf8'));
const raw = readFileSync(policy.agreementPath, 'utf8'),
  agreement = JSON.parse(raw);
const hash = createHash('sha256').update(raw).digest('hex');
const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
if (!token) throw new Error('GitHub read token required');
async function api(path, method = 'GET', body) {
  const response = await fetch(`https://api.github.com/${path}`, {
    method,
    signal: AbortSignal.timeout(30000),
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) throw new Error(`GitHub ${method} ${path}: ${response.status}`);
  return response.json();
}
async function pages(path) {
  const all = [];
  for (let page = 1; ; page++) {
    const batch = await api(`${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`);
    all.push(...batch);
    if (batch.length < 100) return all;
  }
}
const event = process.env.GITHUB_EVENT_PATH ? JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8')) : {};
const number = Number(process.env.PR_NUMBER || event.pull_request?.number || (event.issue?.pull_request && event.issue.number));
const pulls = number
  ? [await api(`repos/${policy.repository}/pulls/${number}`)]
  : await api(`repos/${policy.repository}/pulls?state=open&head=Lilka-Tech:dev&base=main`);
let failed = false;
for (const listedPR of pulls) {
  // The open-PR listing omits the commit count; hydrate the full PR before
  // comparing the complete immutable history (push events use that listing).
  const pr = await api(`repos/${policy.repository}/pulls/${listedPR.number}`);
  if (pr.state !== 'open') continue;
  const commits = await collectPullRequestCommits(api, policy.repository, pr);
  const comments = await pages(`repos/${policy.repository}/issues/${pr.number}/comments`);
  const authors = [],
    unknownAuthors = [];
  if (pr.user.type === 'User') authors.push(pr.user.login);
  else unknownAuthors.push('A human contributor must own or attest the automated PR');
  for (const commit of commits) {
    if (commit.author?.type === 'User') authors.push(commit.author.login);
    else if (commit.author?.type !== 'Bot') unknownAuthors.push(`Unlinked author: ${commit.sha.slice(0, 12)}`);
    // GitHub resolves coauthor trailers to authenticated accounts through GraphQL.
    if (/^co-authored-by:/im.test(commit.commit.message)) {
      const [owner, name] = policy.repository.split('/');
      const response = await api('graphql', 'POST', {
        query:
          'query($owner:String!,$name:String!,$oid:GitObjectID!){repository(owner:$owner,name:$name){object(oid:$oid){... on Commit{authors(first:100){nodes{name user{login databaseId}} pageInfo{hasNextPage}}}}}}',
        variables: { owner, name, oid: commit.sha },
      });
      const resolved = response.data?.repository?.object?.authors;
      if (!resolved || resolved.pageInfo.hasNextPage) unknownAuthors.push(`Unresolved coauthors: ${commit.sha.slice(0, 12)}`);
      for (const author of resolved?.nodes || []) {
        if (author.user && policy.toolAttributions?.some((tool) => tool.databaseId === author.user.databaseId && tool.login === author.user.login)) continue;
        if (author.user) authors.push(author.user.login);
        else unknownAuthors.push(`Unlinked coauthor on ${commit.sha.slice(0, 12)}`);
      }
    }
  }
  const result = evaluateContributors({ authors, comments, version: agreement.version, hash, licensors: policy.projectLicensors, unknownAuthors });
  console.log(`PR #${pr.number} (${commits.length} commits): ${JSON.stringify(result)}`);
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `## Contributor agreement · PR #${pr.number}\n\n${result.ok ? 'All human authors are covered.' : `Missing: ${[...result.missing, ...result.unknownAuthors].join(', ')}`}\n\n[Read and accept](https://lilka.tech/contribute) · version ${agreement.version}\n`,
    );
  // Write only from the trusted default/base branch workflow, never a PR checkout.
  if (process.env.PUBLISH_CLA_STATUS === 'true')
    await api(`repos/${policy.repository}/statuses/${pr.head.sha}`, 'POST', {
      state: result.ok ? 'success' : 'failure',
      context: 'contributor-agreement',
      description: result.ok ? 'Contributors covered by the agreement or project ownership' : 'Contributor agreement needs attention',
      target_url: 'https://lilka.tech/contribute',
    });
  failed ||= !result.ok;
}
if (failed) process.exitCode = 1;
