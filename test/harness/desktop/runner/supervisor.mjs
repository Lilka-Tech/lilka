import { execFileSync, spawn } from 'node:child_process';
import { mkdtemp, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { setTimeout as sleep } from 'node:timers/promises';
import { validateFontAssets } from './font-assets.mjs';
import { BLOCKED_LOCAL_SERVICE_PORTS } from './local-endpoints.mjs';
import { loopbackManifestSeatbeltRules, validateLoopbackPortManifest } from './loopback-port-manifest.mjs';

const quote = (value) => JSON.stringify(value);
function processTable() {
  if (process.platform === 'win32') throw new Error('UNSUPPORTED: Windows ownership requires a Job Object runner');
  const output = execFileSync('/bin/ps', ['-axo', 'pid=,ppid=,pgid=,lstart=,rss='], { encoding: 'utf8', timeout: 2000, maxBuffer: 4 * 1024 * 1024 });
  return output.split('\n').flatMap((line) => {
    const m = line.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+(.{24})\s+(\d+)$/);
    return m ? [{ pid: +m[1], ppid: +m[2], pgid: +m[3], startTime: m[4], rssKiB: +m[5] }] : [];
  });
}

/** OS policy is inherited by subprocesses, including children that create a new process group. */
export async function createHarnessSupervisor({ environment, repoRoot = process.cwd(), graceMs = 1500, fontAssets = [], loopbackAllocator } = {}) {
  if (!environment?.root || !environment?.env?.LILKA_HARNESS_RUN_ID) throw new Error('Exclusive harness environment required');
  const fontProof = await validateFontAssets(fontAssets);
  const root = await realpath(environment.root);
  const loopbackManifest = loopbackAllocator ? await validateLoopbackPortManifest({ descriptor: loopbackAllocator.descriptor, environment }) : null;
  if (loopbackAllocator && (!loopbackAllocator.take || !loopbackAllocator.release)) throw Error('LOOPBACK_ALLOCATOR_CAPABILITY_REQUIRED');
  repoRoot = await realpath(repoRoot);
  const ledger = new Map();
  const launches = [];
  const pendingLaunches = new Set();
  let closed = false;
  let cleanupComplete = false;
  let closingPromise;
  let cleanupReport;
  let samplingError;
  let stoppingPromise;
  let stoppingSignal;
  let stopFailed = false;
  const stopHistory = [];
  const retiredIdentities = [];
  const policyPath = path.join(root, 'isolation.sb');
  const readRoots = [repoRoot, root, path.dirname(await realpath(process.execPath))];
  const configuredNode = environment.env.LILKA_HARNESS_NODE_PATH;
  if (typeof configuredNode !== 'string' || !path.isAbsolute(configuredNode)) throw new Error('HARNESS_NODE_PATH_INVALID');
  const nodeExecutable = await realpath(configuredNode);
  if (!(await stat(nodeExecutable)).isFile()) throw new Error('HARNESS_NODE_PATH_INVALID');
  const nodeCandidates = [nodeExecutable];
  for (const candidate of nodeCandidates) {
    try {
      readRoots.push(path.dirname(await realpath(candidate)));
    } catch {}
  }
  // Local sources/runtimes are readable, personal state is not; writable state is exclusive.
  const userHome = process.env.HOME;
  const metadataAncestors = new Set();
  for (const readable of [...readRoots, ...fontProof.map((asset) => asset.path)]) {
    let parent = path.dirname(readable);
    while (parent !== path.dirname(parent)) {
      metadataAncestors.add(parent);
      parent = path.dirname(parent);
    }
  }
  const deniedLocalServices = BLOCKED_LOCAL_SERVICE_PORTS.map((port) => `(deny network-outbound (remote ip "localhost:${port}"))`).join('\n');
  const tcpRules = loopbackManifest
    ? loopbackManifestSeatbeltRules(loopbackManifest)
    : '(allow network-inbound (local ip "localhost:*"))\n(allow network-outbound (remote ip "localhost:*"))\n(allow network-bind (local ip "localhost:*"))';
  const policy = `(version 1)\n(allow default)\n(deny network*)\n${tcpRules}\n(allow network-bind (subpath ${quote(root)}))\n(allow network-outbound (subpath ${quote(root)}))\n${deniedLocalServices}\n(deny file-write*)\n(allow file-write* (subpath ${quote(root)}) (literal "/dev/null") (literal "/dev/tty"))\n${userHome ? `(deny file-read* (subpath ${quote(userHome)}))\n` : ''}(allow file-read* ${readRoots.map((r) => `(subpath ${quote(r)})`).join(' ')})\n${fontProof.length ? `(allow file-read-data file-read-metadata ${fontProof.map((asset) => `(literal ${quote(asset.path)})`).join(' ')})\n` : ''}${metadataAncestors.size ? `(allow file-read-metadata ${[...metadataAncestors].map((r) => `(literal ${quote(r)})`).join(' ')})\n` : ''}(deny mach-lookup (global-name "com.apple.securityd"))\n(deny file-read* (regex #"/\\.env($|[./])"))\n`;
  if (process.platform === 'darwin') {
    await writeFile(policyPath, policy);
    if (loopbackManifest && environment.paths?.artifacts) await writeFile(path.join(environment.paths.artifacts, 'isolation-strict-loopback.sb'), policy);
  }
  const register = (pid, role = 'child', trustedSpawn = false) => {
    const table = processTable();
    const row = table.find((p) => p.pid === pid);
    if (!row) return;
    if (!trustedSpawn && !ledger.has(pid)) {
      let ancestor = row;
      const visited = new Set();
      while (ancestor && !ledger.has(ancestor.pid) && !visited.has(ancestor.pid)) {
        visited.add(ancestor.pid);
        ancestor = table.find((p) => p.pid === ancestor.ppid);
      }
      if (!ancestor || !ledger.has(ancestor.pid) || ledger.get(ancestor.pid).startTime !== ancestor.startTime)
        throw new Error('Unowned PID registration rejected');
    }
    const existing = ledger.get(pid);
    if (existing && existing.startTime !== row.startTime) {
      if (!trustedSpawn) throw new Error(`Owned PID reused: ${pid}`);
      retiredIdentities.push(existing); // New trusted spawn may reuse a retired numeric PID; preserve old identity evidence.
    }
    ledger.set(pid, { ...row, role: existing?.role ?? role });
  };
  const scan = () => {
    const table = processTable();
    let progress = true;
    while (progress) {
      progress = false;
      for (const row of table) {
        if (ledger.has(row.pid)) continue;
        const parent = ledger.get(row.ppid);
        if (parent && table.some((p) => p.pid === parent.pid && p.startTime === parent.startTime)) {
          ledger.set(row.pid, { ...row, role: 'descendant' });
          progress = true;
        }
      }
    }
    return table.filter((p) => ledger.get(p.pid)?.startTime === p.startTime).map((p) => ({ ...ledger.get(p.pid), ...p }));
  };
  const timer = setInterval(() => {
    try {
      scan();
    } catch (e) {
      samplingError = e;
    }
  }, 100);
  timer.unref();
  const stopProcesses = ({ initialSignal = 'SIGTERM' } = {}) => {
    if (!['SIGTERM', 'SIGKILL'].includes(initialSignal)) return Promise.reject(new Error('Only SIGTERM or SIGKILL may stop owned processes'));
    if (stoppingPromise)
      return stoppingSignal === initialSignal ? stoppingPromise : Promise.reject(new Error('Owned stop already in progress with another signal'));
    stoppingSignal = initialSignal;
    stoppingPromise = (async () => {
      const errors = [];
      const attempt = { signal: initialSignal, startedAtUtc: new Date().toISOString(), startedAtMonotonicMs: performance.now() };
      stopHistory.push(attempt);
      const signalRows = (rows, sig) => {
        // One bounded fresh identity snapshot per signal phase, not an O(PIDs)
        // sequence of synchronous ps subprocesses whose individual deadlines add up.
        const current = new Map(processTable().map((row) => [row.pid, row]));
        for (const row of rows)
          if (current.get(row.pid)?.startTime === row.startTime) {
            try {
              process.kill(row.pid, sig);
            } catch (error) {
              if (error.code !== 'ESRCH') errors.push(error);
            }
          }
      };
      let remaining = [];
      try {
        let launchTimer;
        try {
          await Promise.race([
            Promise.allSettled([...pendingLaunches]),
            new Promise((_, reject) => {
              launchTimer = setTimeout(() => reject(new Error('Pending owned spawn settlement deadline exceeded')), 2000);
            }),
          ]);
        } catch (error) {
          errors.push(error);
        } finally {
          clearTimeout(launchTimer);
        }
        let live = scan();
        signalRows(live.reverse(), initialSignal);
        if (initialSignal === 'SIGTERM') {
          const deadline = performance.now() + graceMs;
          while (scan().length && performance.now() < deadline) await sleep(25);
        }
        live = scan();
        signalRows(live.reverse(), 'SIGKILL');
        const killDeadline = performance.now() + 2000;
        while (scan().length && performance.now() < killDeadline) await sleep(25);
      } catch (error) {
        errors.push(error);
      }
      try {
        remaining = scan();
      } catch (error) {
        errors.push(error);
      }
      attempt.pendingLaunches = pendingLaunches.size;
      if (pendingLaunches.size) errors.push(new Error('Owned launch has not settled; cleanup cannot be confirmed'));
      if (remaining.length) errors.push(new Error(`Harness cleanup failed: ${remaining.map((p) => p.pid).join(',')}`));
      if (samplingError) errors.push(samplingError);
      attempt.elapsedMs = performance.now() - attempt.startedAtMonotonicMs;
      attempt.remaining = remaining;
      attempt.status = errors.length ? 'failed' : 'exit-confirmed';
      attempt.errors = errors.map((error) => error.message);
      try {
        await writeFile(
          path.join(environment.paths.artifacts, 'process-ledger.json'),
          JSON.stringify(
            { runId: environment.runId, ledger: [...retiredIdentities, ...ledger.values()], remaining, stopHistory, cleanupErrors: attempt.errors },
            null,
            2,
          ),
        );
      } catch (error) {
        errors.push(error);
      }
      if (errors.length) {
        stopFailed = true;
        throw new AggregateError(errors, 'Harness cleanup failed; ownership retained for retry');
      }
      stopFailed = false;
      return {
        status: 'exit-confirmed',
        ownedCount: retiredIdentities.length + ledger.size,
        remaining: 0,
        stopAttempt: stopHistory.length,
        signal: initialSignal,
      };
    })();
    return stoppingPromise.finally(() => {
      stoppingPromise = undefined;
      stoppingSignal = undefined;
    });
  };
  const api = {
    environment,
    policyPath,
    launches,
    fontAssets: fontProof,
    register,
    snapshot() {
      if (samplingError) throw samplingError;
      return scan();
    },
    async spawn(command, args = [], options = {}) {
      if (closed) throw new Error('Supervisor is closed');
      if (stoppingPromise || stopFailed) throw new Error('Supervisor owned processes are stopping or require cleanup retry');
      if (process.platform !== 'darwin') throw new Error('UNSUPPORTED: OS deny-egress policy not implemented on this runner');
      if (!path.isAbsolute(command)) throw new Error('Executable must be absolute');
      const mergedEnv = { ...environment.env, ...options.env };
      for (const key of ['HOME', 'USERPROFILE', 'LILKA_DATA_DIR', 'LILKA_DATABASE_PATH', 'LILKA_HARNESS_RUN_ID', 'TMPDIR', 'MAC_CHROMIUM_TMPDIR']) {
        if (mergedEnv[key] !== environment.env[key]) throw new Error(`Isolation root override rejected: ${key}`);
      }
      const launch = (async () => {
        const child = spawn('/usr/bin/sandbox-exec', ['-f', policyPath, command, ...args], {
          cwd: options.cwd ?? repoRoot,
          env: mergedEnv,
          detached: true,
          stdio: options.stdio ?? ['ignore', 'pipe', 'pipe'],
        });
        await new Promise((resolve, reject) => {
          child.once('spawn', resolve);
          child.once('error', reject);
        });
        register(child.pid, options.role ?? 'root', true);
        launches.push({ pid: child.pid, role: options.role ?? 'root', command, args });
        return child;
      })();
      pendingLaunches.add(launch);
      try {
        return await launch;
      } finally {
        pendingLaunches.delete(launch);
      }
    },
    async proveIsolation() {
      const canary = path.join(root, 'network-probe.mjs');
      let proofLease, externalUnix, outside, probeError;
      const sentinels = [];
      try {
        proofLease = loopbackAllocator ? await loopbackAllocator.take('isolation-probe') : null;
        if (loopbackManifest)
          for (const host of ['127.0.0.1', '::1']) {
            const server = createServer((socket) => socket.destroy());
            await new Promise((resolve, reject) => {
              server.once('error', reject);
              server.listen({ host, port: 0, ...(host === '::1' ? { ipv6Only: true } : {}) }, resolve);
            });
            sentinels.push({ host, port: server.address().port, server });
          }
        const forbidden = path.join(repoRoot, '.lilka-harness-write-forbidden');
        const envSentinel = path.join(root, '.env.harness-canary');
        const unixSocket = path.join(root, 'proof.sock');
        outside = await mkdtemp(path.join(tmpdir(), 'lilka-denied-'));
        const outsideSocket = path.join(await realpath(outside), 'outside.sock');
        externalUnix = createServer((socket) => socket.end());
        await new Promise((resolve, reject) => {
          externalUnix.once('error', reject);
          externalUnix.listen(outsideSocket, resolve);
        });
        await writeFile(envSentinel, 'synthetic-sentinel');
        await writeFile(
          canary,
          `import net from 'node:net';import fs from 'node:fs';\nconst local=net.createServer(s=>s.end());await new Promise((r,j)=>{local.once('error',j);local.listen(${proofLease?.port ?? 0},'127.0.0.1',r)});\nconst loop=await new Promise(r=>{const s=net.connect(local.address().port,'127.0.0.1',()=>{s.destroy();r(true)});s.on('error',()=>r(false))});local.close();\nconst localV6=net.createServer(s=>s.end());await new Promise((r,j)=>{localV6.once('error',j);localV6.listen({port:${proofLease?.port ?? 0},host:'::1',ipv6Only:true},r)});const loopbackIPv6=await new Promise(r=>{const socket=net.connect(localV6.address().port,'::1',()=>{socket.destroy();r(true)});socket.on('error',()=>r(false))});localV6.close();\nconst unix=net.createServer(s=>s.end());await new Promise((r,j)=>{unix.once('error',j);unix.listen(${JSON.stringify(unixSocket)},r)});const privateUnix=await new Promise(r=>{const s=net.connect(${JSON.stringify(unixSocket)},()=>{s.destroy();r(true)});s.on('error',()=>r(false))});unix.close();\nconst outsideUnixDenied=await new Promise(r=>{const s=net.connect(${JSON.stringify(outsideSocket)},()=>{s.destroy();r(false)});s.on('error',e=>r(e.code==='EPERM'||e.code==='EACCES'));s.setTimeout(1000,()=>{s.destroy();r(false)})});\nconst denied=await new Promise(r=>{const s=net.connect(9,'192.0.2.1');s.on('error',e=>{console.error('network-denial',e.code,e.message);r(e.code==='EPERM'||e.code==='EACCES')});s.setTimeout(1000,()=>{s.destroy();r(false)})});\nconst localServicePortsDenied=[];for(const port of ${JSON.stringify(BLOCKED_LOCAL_SERVICE_PORTS)}){let both=true;for(const host of ['127.0.0.1','::1']){const result=await new Promise(r=>{const s=net.connect(port,host,()=>{s.destroy();r(false)});s.on('error',e=>r(e.code==='EPERM'||e.code==='EACCES'));s.setTimeout(1000,()=>{s.destroy();r(false)})});both=both&&result;}if(both)localServicePortsDenied.push(port);}\nconst arbitraryLoopbackDenied=[];for(const target of ${JSON.stringify(sentinels.map(({ host, port }) => ({ host, port })))}){const denied=await new Promise(r=>{const socket=net.connect(target.port,target.host,()=>{socket.destroy();r(false)});socket.on('error',error=>r(error.code==='EPERM'||error.code==='EACCES'));socket.setTimeout(1000,()=>{socket.destroy();r(false)})});arbitraryLoopbackDenied.push({...target,denied});}\nlet writeDenied=false;try{fs.writeFileSync(${JSON.stringify(forbidden)},'forbidden')}catch(e){writeDenied=e.code==='EPERM'||e.code==='EACCES'};\nlet envReadDenied=false;try{fs.readFileSync(${JSON.stringify(envSentinel)})}catch(e){envReadDenied=e.code==='EPERM'||e.code==='EACCES'};console.log(JSON.stringify({loopback:loop,loopbackIPv6,privateUnix,outsideUnixDenied,externalDenied:denied,outsideWriteDenied:writeDenied,envReadDenied,localServicePortsDenied,arbitraryLoopbackDenied}));if(arbitraryLoopbackDenied.some(row=>!row.denied)||!loop||!loopbackIPv6||!privateUnix||!outsideUnixDenied||!denied||!writeDenied||!envReadDenied||localServicePortsDenied.length!==${BLOCKED_LOCAL_SERVICE_PORTS.length})process.exitCode=1;`,
        );
        const child = await api.spawn(nodeExecutable, [canary], { role: 'isolation-proof' });
        let stdout = '',
          stderr = '';
        child.stdout.on('data', (c) => (stdout += c));
        child.stderr.on('data', (c) => (stderr += c));
        const code = await new Promise((r) => child.once('close', r));
        if (code !== 0) throw new Error(`Isolation proof failed (${code}): ${stderr.slice(-2000)} ${stdout}`);
        const proof = JSON.parse(stdout.trim());
        return {
          ...proof,
          loopbackAllowlist: loopbackManifest
            ? { enforced: true, manifestSha256: loopbackManifest.sha256, ports: loopbackManifest.ports, arbitraryLiveSentinels: proof.arbitraryLoopbackDenied }
            : { enforced: false, scope: 'qualified legacy dynamic loopback profile' },
          fontAssets: fontProof,
          probeRuntime: nodeExecutable,
          enforcement: 'macOS sandbox-exec inherited process policy',
          platform: process.platform,
          runId: environment.runId,
          credentialIsolation: 'environment allowlist, personal-home read deny, securityd lookup deny; no claim of separate OS account',
        };
      } catch (error) {
        probeError = error;
        throw error;
      } finally {
        const tasks = [
          ...sentinels.map(({ server }) =>
            server.listening ? new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve()))) : Promise.resolve(),
          ),
          externalUnix?.listening ? new Promise((resolve, reject) => externalUnix.close((error) => (error ? reject(error) : resolve()))) : Promise.resolve(),
          proofLease ? loopbackAllocator.release(proofLease) : Promise.resolve(),
        ];
        const cleanup = await Promise.allSettled(tasks);
        const errors = cleanup.filter((row) => row.status === 'rejected').map((row) => row.reason);
        if (outside && cleanup[sentinels.length].status === 'fulfilled') {
          try {
            await rm(outside, { recursive: true, force: true });
          } catch (error) {
            errors.push(error);
          }
        }
        if (errors.length) throw new AggregateError(probeError ? [probeError, ...errors] : errors, 'ISOLATION_PROBE_CLEANUP_FAILED', { cause: probeError });
      }
    },
    async stopOwned(options = {}) {
      if (closed) throw new Error('Supervisor is closed');
      return stopProcesses(options);
    },
    async close() {
      if (cleanupComplete) return cleanupReport;
      if (closingPromise) return closingPromise;
      closed = true;
      clearInterval(timer);
      closingPromise = (async () => {
        cleanupReport = await stopProcesses();
        if (loopbackAllocator) cleanupReport.loopbackReservations = await loopbackAllocator.close();
        cleanupComplete = true;
        return cleanupReport;
      })();
      try {
        return await closingPromise;
      } finally {
        closingPromise = undefined;
      }
    },
  };
  return api;
}
