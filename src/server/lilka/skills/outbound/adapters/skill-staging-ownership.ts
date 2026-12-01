import { randomUUID } from 'node:crypto';
import { lstat, mkdtemp, open, opendir, realpath, rename, rm } from 'node:fs/promises';
import { hostname } from 'node:os';
import path from 'node:path';

type StageOwner = {
  version: number;
  phase: string;
  nonce: string;
  pid: number;
  hostname: string;
  root: string;
  rootDev: string;
  rootIno: string;
  createdAt: string;
};

const SKIP_REASONS = [
  'UNSAFE_STAGE',
  'UNKNOWN_STAGE',
  'UNSAFE_DESCRIPTOR',
  'DESCRIPTOR_CHANGED',
  'DESCRIPTOR_OVERSIZE',
  'FOREIGN_OWNER',
  'OWNER_NOT_DEAD',
  'UNSAFE_NEXT',
  'INVENTORY_LIMIT',
  'BYTE_LIMIT',
  'SYMLINK',
  'SPECIAL_FILE',
  'IDENTITY_CHANGED',
  'STAGE_CHANGED',
  'UNAVAILABLE',
] as const;
const OWNER_KEYS = ['version', 'nonce', 'pid', 'hostname', 'root', 'rootDev', 'rootIno', 'createdAt', 'phase'].sort();
const DESCRIPTOR = 'owner-v1.json';
const MAX_ENTRIES = 4096,
  MAX_BYTES = 32 * 1024 * 1024,
  MAX_MS = 2000;
export async function createOwnedSkillStage(base: string) {
  const root = await realpath(base),
    identity = await lstat(root);
  const directory = await mkdtemp(path.join(root, '.lilka-skill-'));
  const descriptor = {
    version: 1,
    nonce: randomUUID(),
    pid: process.pid,
    hostname: hostname(),
    root,
    rootDev: String(identity.dev),
    rootIno: String(identity.ino),
    createdAt: new Date().toISOString(),
    phase: 'staging',
  };
  const temporary = path.join(directory, '.owner-pending');
  try {
    const file = await open(temporary, 'wx', 0o600);
    try {
      await file.writeFile(JSON.stringify(descriptor));
      await file.sync();
    } finally {
      await file.close();
    }
    await rename(temporary, path.join(directory, DESCRIPTOR));
    return directory;
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
}
/** Metadata-only inventory; descriptor is the sole small content read. Unknown and recoverable backups remain untouched. */
export async function cleanupOwnedSkillStages(base: string) {
  const report = {
    removed: 0,
    skipped: 0,
    scanned: 0,
    logicalBytes: 0,
    status: 'completed' as 'completed' | 'bounded' | 'unavailable',
    skipReasons: Object.fromEntries(SKIP_REASONS.map((key) => [key, 0])) as Record<(typeof SKIP_REASONS)[number], number>,
  };
  const started = Date.now();
  let entries = 0,
    inventoriedBytes = 0;
  try {
    const root = await realpath(base),
      rootStat = await lstat(root);
    const rootDirectory = await opendir(root);
    try {
      for await (const candidate of rootDirectory) {
        if (++entries > MAX_ENTRIES || Date.now() - started > MAX_MS) {
          report.status = 'bounded';
          break;
        }
        if (!candidate.name.startsWith('.lilka-skill-')) continue;
        report.scanned++;
        try {
          const directory = path.join(root, candidate.name),
            stage = await lstat(directory);
          if (!stage.isDirectory() || stage.isSymbolicLink() || (await realpath(directory)) !== directory) throw Error('UNSAFE_STAGE');
          const names: string[] = [];
          const listing = await opendir(directory);
          for await (const entry of listing) {
            names.push(entry.name);
            if (names.length > 2) break;
          }
          if (names.length !== 2 || !names.includes(DESCRIPTOR) || !names.includes('next')) throw Error('UNKNOWN_STAGE');
          const descriptorPath = path.join(directory, DESCRIPTOR),
            stat = await lstat(descriptorPath);
          if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 2048) throw Error('UNSAFE_DESCRIPTOR');
          const handle = await open(descriptorPath, 'r');
          let owner: StageOwner;
          try {
            const actual = await handle.stat();
            if (actual.ino !== stat.ino || actual.dev !== stat.dev) throw Error('DESCRIPTOR_CHANGED');
            const buffer = Buffer.alloc(2049);
            const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
            if (bytesRead > 2048) throw Error('DESCRIPTOR_OVERSIZE');
            owner = JSON.parse(buffer.subarray(0, bytesRead).toString());
          } finally {
            await handle.close();
          }
          if (
            !owner ||
            typeof owner !== 'object' ||
            Array.isArray(owner) ||
            Object.keys(owner).sort().join('|') !== OWNER_KEYS.join('|') ||
            owner.version !== 1 ||
            owner.phase !== 'staging' ||
            typeof owner.nonce !== 'string' ||
            !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(owner.nonce) ||
            !Number.isSafeInteger(owner.pid) ||
            owner.pid < 1 ||
            owner.hostname !== hostname() ||
            owner.root !== root ||
            owner.rootDev !== String(rootStat.dev) ||
            owner.rootIno !== String(rootStat.ino) ||
            typeof owner.createdAt !== 'string' ||
            !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(owner.createdAt) ||
            !Number.isFinite(Date.parse(owner.createdAt)) ||
            new Date(owner.createdAt).toISOString() !== owner.createdAt
          )
            throw Error('FOREIGN_OWNER');
          const dead = () => {
            try {
              process.kill(owner.pid, 0);
              return false;
            } catch (error) {
              return (error as NodeJS.ErrnoException).code === 'ESRCH';
            }
          };
          if (!dead()) throw Error('OWNER_NOT_DEAD');
          const nextIdentity = await lstat(path.join(directory, 'next'));
          if (!nextIdentity.isDirectory() || nextIdentity.isSymbolicLink()) throw Error('UNSAFE_NEXT');
          let bytes = 0;
          const walk = async (current: string): Promise<void> => {
            const item = await lstat(current);
            if (++entries > MAX_ENTRIES || Date.now() - started > MAX_MS) throw Error('INVENTORY_LIMIT');
            if (item.isSymbolicLink()) throw Error('SYMLINK');
            if (item.isFile()) {
              bytes += item.size;
              inventoriedBytes += item.size;
              if (inventoriedBytes > MAX_BYTES) throw Error('BYTE_LIMIT');
              return;
            }
            if (!item.isDirectory()) throw Error('SPECIAL_FILE');
            const children = await opendir(current);
            for await (const child of children) await walk(path.join(current, child.name));
          };
          await walk(path.join(directory, 'next'));
          const final = await lstat(directory),
            finalRoot = await lstat(root),
            finalOwner = await lstat(descriptorPath),
            finalNext = await lstat(path.join(directory, 'next'));
          if (
            finalNext.ino !== nextIdentity.ino ||
            finalNext.dev !== nextIdentity.dev ||
            !finalNext.isDirectory() ||
            finalNext.isSymbolicLink() ||
            final.ino !== stage.ino ||
            final.dev !== stage.dev ||
            finalRoot.ino !== rootStat.ino ||
            finalRoot.dev !== rootStat.dev ||
            finalOwner.ino !== stat.ino ||
            finalOwner.dev !== stat.dev ||
            !dead() ||
            (await realpath(directory)) !== directory
          )
            throw Error('IDENTITY_CHANGED');
          // Recheck exact entries immediately before deletion. No previous/unknown item is eligible.
          const again: string[] = [];
          for await (const entry of await opendir(directory)) {
            again.push(entry.name);
            if (again.length > 2) break;
          }
          if (again.length !== 2 || !again.includes(DESCRIPTOR) || !again.includes('next')) throw Error('STAGE_CHANGED');
          await rm(directory, { recursive: true, force: false });
          report.removed++;
          report.logicalBytes += bytes;
        } catch (error) {
          const raw = error instanceof Error ? error.message : '';
          const reason = (SKIP_REASONS as readonly string[]).includes(raw) ? (raw as (typeof SKIP_REASONS)[number]) : 'UNAVAILABLE';
          report.skipReasons[reason]++;
          if (['INVENTORY_LIMIT', 'BYTE_LIMIT'].includes(reason)) report.status = 'bounded';
          report.skipped++;
        }
      }
    } finally {
      await rootDirectory.close().catch(() => {});
    }
  } catch {
    report.status = 'unavailable';
    report.skipReasons.UNAVAILABLE++;
  }
  return report;
}
