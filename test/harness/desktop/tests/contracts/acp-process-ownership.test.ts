import { expect, test } from 'bun:test';
import { lstat, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createHarnessEnvironment } from '../../runner/environment.mjs';
import { createHarnessSupervisor } from '../../runner/supervisor.mjs';

test.skipIf(process.platform !== 'darwin')(
  'ACP manager confirms actual owned subtree under inherited H01 policy',
  async () => {
    const environment = await createHarnessEnvironment();
    const supervisor = await createHarnessSupervisor({ environment, graceMs: 100 });
    let timer;
    try {
      expect((await lstat(environment.env.LILKA_HARNESS_PROCESS_INSPECTOR_PATH)).mode & 0o6000).toBe(0);
      const config = JSON.parse(await readFile('tsconfig.json', 'utf8'));
      config.compilerOptions.baseUrl = process.cwd();
      await writeFile(path.join(environment.root, 'tsconfig.json'), JSON.stringify(config));
      const file = path.join(process.cwd(), 'src/server/lilka/messages/outbound/adapters/acp-process-manager.adapter.ts');
      const script = `import{AcpProcessManager}from${JSON.stringify(file)};
const m=new AcpProcessManager({info(){},error(...x){console.error(...x)}});
const digest=process.env.LILKA_HARNESS_PROCESS_INSPECTOR_SHA256;process.env.LILKA_HARNESS_PROCESS_INSPECTOR_SHA256='0'.repeat(64);
let rejected=false;try{m.spawn({id:'invalid-owned-fixture',acpCommand:process.execPath},undefined,{args:JSON.stringify(['--no-env-file','-e','setInterval(()=>{},1000)'])});}catch(error){rejected=String(error).includes('ACP_PROCESS_INSPECTOR_OVERRIDE_INVALID');}
if(!rejected)throw Error('UNVERIFIED_INSPECTOR_ACCEPTED');await m.onApplicationShutdown();if(AcpProcessManager.resourceSnapshot().active!==0)throw Error('FAILED_OWNERSHIP_LEASE_RETAINED');process.env.LILKA_HARNESS_PROCESS_INSPECTOR_SHA256=digest;
const p=m.spawn({id:'owned-fixture',acpCommand:process.execPath},undefined,{args:JSON.stringify(['--no-env-file','-e','console.log("ready");setInterval(()=>{},1000)'])});
await new Promise(r=>p.stdout.once('data',r));await p.terminate();await m.onApplicationShutdown();if(AcpProcessManager.resourceSnapshot().active!==0)throw Error('LEASE_RETAINED');console.log('OWNERSHIP_CONFIRMED');`;
      const child = await supervisor.spawn(process.execPath, ['--no-env-file', '-e', script], { cwd: environment.root, role: 'ownership-contract' });
      let output = '';
      for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk: Buffer) => (output = (output + chunk).slice(-16384)));
      const code = await Promise.race([
        new Promise((r) => child.once('close', r)),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(Error(output)), 15000);
        }),
      ]);
      expect(output).toContain('OWNERSHIP_CONFIRMED');
      expect(code).toBe(0);
    } finally {
      clearTimeout(timer);
      await supervisor.close();
      await environment.cleanup();
    }
  },
  30000,
);
