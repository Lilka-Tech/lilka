/**
 * TLS is verified by default. `DATABASE_SSL_REJECT_UNAUTHORIZED=false` exists
 * only for local/self-signed development databases and must never be used in
 * production.
 */
export function postgresSslOptions(env: NodeJS.ProcessEnv = process.env): { rejectUnauthorized: boolean } | undefined {
  if (env.DATABASE_SSL !== 'true') return undefined;
  return { rejectUnauthorized: env.DATABASE_SSL_REJECT_UNAUTHORIZED !== 'false' };
}
