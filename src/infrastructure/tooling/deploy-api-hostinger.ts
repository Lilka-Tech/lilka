#!/usr/bin/env bun
/**
 * Builds/pushes the lilka-api image and rolls it out on the Hostinger VPS.
 *
 * Prerequisites:
 * - docker logged into ghcr.io (`gh auth token | docker login ghcr.io -u Caleul --password-stdin`)
 * - Hostinger MCP/API credentials configured for mcp-of-mcps
 * - ghcr package `lilka-api` visibility set to Public (GitHub UI only — no API exists)
 */

import { $ } from 'bun';

const IMAGE = 'ghcr.io/caleul/lilka-api:latest';
const PACKAGE_API = 'user/packages/container/lilka-api';
const PUBLIC_SETTINGS_URL = 'https://github.com/users/Caleul/packages/container/package/lilka-api/settings';

async function ensurePublicPackage(): Promise<void> {
  const result = await $`gh api ${PACKAGE_API} --jq .visibility`.quiet();
  const visibility = result.stdout.toString().trim();
  if (visibility === 'public') {
    console.log('[deploy] ghcr package is public');
    return;
  }

  console.error('[deploy] ghcr package is still private.');
  console.error(`[deploy] Open ${PUBLIC_SETTINGS_URL} and change visibility to Public.`);
  console.error('[deploy] GitHub does not expose an API for this step.');
  process.exit(1);
}

async function buildAndPush(): Promise<void> {
  console.log('[deploy] building linux/amd64 image…');
  await $`docker build --platform linux/amd64 -f src/infrastructure/docker/api.Dockerfile -t ${IMAGE} .`;
  console.log('[deploy] pushing to ghcr.io…');
  await $`docker push ghcr.io/caleul/lilka-api:latest`;
  console.log(`[deploy] pushed ${IMAGE}`);
}

async function main(): Promise<void> {
  await buildAndPush();
  await ensurePublicPackage();
  console.log('[deploy] Image is ready. Roll out via Hostinger MCP:');
  console.log('  VPS_createNewProjectV1 / VPS_updateProjectV1');
  console.log('  project_name=lilka-api, virtualMachineId=1813904');
  console.log('  content=src/infrastructure/docker/compose.hostinger.yml');
  console.log('  environment=existing /opt/lilka-api/.env values on VPS');
}

void main();
