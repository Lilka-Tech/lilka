import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { HealthOutput } from 'fallow/types';
import type { DiagnoseResult as NestjsDoctorResult } from 'nestjs-doctor/api';
import type { JsonReport as ReactDoctorReport } from 'react-doctor/api';
import { assertQualityBaseline, qualitySnapshot } from '../../../src/infrastructure/repo/scripts/ci/quality-ratchet.mjs';

interface HealthGates {
  reactDoctor: { minimumScore: number; maximumErrors: number };
  nestjsDoctor: { minimumScore: number; maximumErrors: number };
  fallow: { minimumScore: number };
}

interface ReactHealthReport {
  ok: boolean;
  error: { message: string } | null;
  summary: { score: number; errorCount: number; warningCount: number; affectedFileCount: number };
}

interface NestHealthReport {
  score: { value: number; label: string };
  summary: { total: number; errors: number; warnings: number; info: number };
}

function validateFindings(report: { findings?: unknown[]; health_score?: { score?: number } }, binary: string): void {
  assert(Array.isArray(report.findings), `${binary} failed without findings`);
  assert(report.findings.length > 0, `${binary} failed without findings`);
  assert(Number.isFinite(report.health_score?.score), `${binary} failed without a health score`);
}

function runJson<T extends object>(binary: string, args: string[]): T {
  const result = Bun.spawnSync([resolve('node_modules/.bin', binary), ...args], {
    cwd: process.cwd(),
    stdout: 'pipe',
    stderr: 'pipe',
    env: process.env,
  });
  const allowedExits = binary === 'fallow' ? [0, 1] : [0];
  assert(allowedExits.includes(result.exitCode), `${binary} exited ${result.exitCode}: ${result.stderr.toString().trim()}`);
  const output = result.stdout.toString().trim();
  assert(output, `${binary} produced no JSON output: ${result.stderr.toString().trim()}`);
  const parsed = JSON.parse(output);
  if (result.exitCode === 1) validateFindings(parsed, binary);
  return parsed as T;
}

const gates = JSON.parse(readFileSync('src/infrastructure/repo/health-gates.json', 'utf8')) as HealthGates;
const failures: string[] = [];

// Scope to the React source root. Scanning '.' traverses huge non-source dirs (output/, .stryker-tmp/,
// dist-runner/, .lilka/) and OOMs; src/client is the only React codebase.
const react = runJson<ReactDoctorReport & ReactHealthReport>('react-doctor', ['src/client', '--no-supply-chain', '--no-lint', '--json']);
if (!react.ok && react.error) failures.push(`React Doctor could not scan: ${react.error.message}`);
if (react.summary.score < gates.reactDoctor.minimumScore) failures.push(`React Doctor score ${react.summary.score} is below ${gates.reactDoctor.minimumScore}`);
if (react.summary.errorCount > gates.reactDoctor.maximumErrors)
  failures.push(`React Doctor errors ${react.summary.errorCount} exceed ${gates.reactDoctor.maximumErrors}`);
console.log(
  `React Doctor: ${react.summary.score}/100, ${react.summary.errorCount} errors, ${react.summary.warningCount} warnings in ${react.summary.affectedFileCount} files`,
);

const nest = runJson<NestjsDoctorResult & NestHealthReport>('nestjs-doctor', [
  'src/server',
  '--json',
  '--config',
  'src/infrastructure/repo/configs/doctor.config.json',
]);
if (nest.score.value < gates.nestjsDoctor.minimumScore) failures.push(`NestJS Doctor score ${nest.score.value} is below ${gates.nestjsDoctor.minimumScore}`);
if (nest.summary.errors > gates.nestjsDoctor.maximumErrors)
  failures.push(`NestJS Doctor errors ${nest.summary.errors} exceed ${gates.nestjsDoctor.maximumErrors}`);
console.log(`NestJS Doctor: ${nest.score.value}/100 (${nest.score.label}), ${nest.summary.errors} errors, ${nest.summary.warnings} warnings`);

const fallow = runJson<HealthOutput>('fallow', ['health', '--format', 'json', '--quiet', '--config', 'src/infrastructure/repo/configs/.fallowrc.json']);
if (!fallow.health_score) throw new Error('Fallow did not return a health score');
if (fallow.health_score.score < gates.fallow.minimumScore)
  failures.push(`Fallow health score ${fallow.health_score.score} is below ${gates.fallow.minimumScore}`);
console.log(
  `Fallow: ${fallow.health_score.score.toFixed(1)}/100 (${fallow.health_score.grade}), ${fallow.summary.functions_above_threshold} complex functions across ${fallow.summary.files_analyzed} files`,
);

if (failures.length) {
  throw new Error(`Repository health gates failed:\n- ${failures.join('\n- ')}`);
}

const snapshot = qualitySnapshot(react, nest, fallow);
mkdirSync('reports/quality', { recursive: true });
writeFileSync('reports/quality/current.json', JSON.stringify(snapshot, null, 2) + '\n');
assertQualityBaseline(snapshot, JSON.parse(readFileSync('src/infrastructure/repo/quality-baseline.json', 'utf8')));
