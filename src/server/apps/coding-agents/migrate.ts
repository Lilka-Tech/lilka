import 'reflect-metadata';
import { runCodingAgentsMigrations } from './database/data-source';

async function main() {
  await runCodingAgentsMigrations();
}

void main();
