import { writeFileSync } from 'node:fs';

const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
if (!token) throw new Error('GH_TOKEN is required to read the repository contributors');
async function get(path) {
  const response = await fetch(`https://api.github.com/${path}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' } });
  if (!response.ok) throw new Error(`GitHub returned ${response.status} for contributor lookup`);
  return response.json();
}
const users = [];
for (let page = 1; ; page++) {
  const batch = await get(`repos/Lilka-Tech/lilka/contributors?per_page=100&page=${page}`);
  for (const contributor of batch) {
    if (contributor.type !== 'User') continue;
    const profile = await get(`users/${encodeURIComponent(contributor.login)}`);
    users.push({ login: contributor.login, name: profile.name || contributor.login, url: contributor.html_url });
  }
  if (batch.length < 100) break;
}
writeFileSync(
  'src/client/website/contributors.ts',
  `// Public contributor profiles from the GitHub contributors API; no email addresses.\nexport const contributors = ${JSON.stringify(users, null, 2)} as const;\n`,
);
console.log(`Recorded ${users.length} human contributor profiles`);
