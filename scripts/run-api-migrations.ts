import { runApiMigrations } from '@/server/api/database/data-source';

async function main() {
  if (!process.env.DATABASE_URL) {
    console.error('DATABASE_URL is required to run API migrations.');
    process.exit(1);
  }

  await runApiMigrations();
  console.log('API migrations completed successfully.');
}

main().catch((error) => {
  console.error('API migration failed:', error);
  process.exit(1);
});
