export function signatureFor(version, hash, name) {
  return `I agree to the Lilka Contributor Agreement v${version} (SHA-256: ${hash}).\nName: ${name}`;
}
export function evaluateContributors({ authors, comments, version, hash, licensors = [], unknownAuthors = [] }) {
  const excluded = new Set(licensors.map((login) => login.toLowerCase()));
  const records = [];
  const missing = [];
  for (const login of [...new Set(authors.map((login) => login.toLowerCase()))]) {
    if (excluded.has(login)) {
      records.push({ login, basis: 'project licensor' });
      continue;
    }
    // Only a full, unquoted statement by this authenticated account counts. Editing a comment is rechecked.
    const prefix = `I agree to the Lilka Contributor Agreement v${version} (SHA-256: ${hash}).\nName: `;
    const signed = comments.find(
      (comment) =>
        comment.user?.type === 'User' &&
        comment.user.login.toLowerCase() === login &&
        comment.body?.trim().startsWith(prefix) &&
        /^[^\r\n]{2,120}$/.test(comment.body.trim().slice(prefix.length)),
    );
    if (signed)
      records.push({
        login,
        basis: 'signed comment',
        name: signed.body.trim().slice(prefix.length),
        commentUrl: signed.html_url,
        updatedAt: signed.updated_at,
      });
    else missing.push(login);
  }
  return { ok: missing.length === 0 && unknownAuthors.length === 0, missing, unknownAuthors, records };
}
