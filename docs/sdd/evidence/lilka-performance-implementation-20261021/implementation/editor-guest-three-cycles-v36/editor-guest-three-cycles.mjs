import {mkdir,readFile,writeFile,cp} from 'node:fs/promises';import path from 'node:path';
import {lane,WORKSPACE,inferenceProof} from './common.mjs';
import {verifyEditorRetention} from '/Users/caleul/Documents/Work/Projects/lilka/test/harness/desktop/scenarios/editor-retention.mjs';
import {verifyGuestLifecycle} from '/Users/caleul/Documents/Work/Projects/lilka/test/harness/desktop/scenarios/guest-lifecycle.mjs';
export async function main(argv=process.argv.slice(2)){
 if(!argv.includes('--execute-owned-editor-cycles'))throw Error('EXPLICIT_OWNED_EDITOR_EXECUTION_REQUIRED');
 const receipt=JSON.parse(await readFile('/tmp/lilka-performance-implementation-20261021/candidate-v36-build-receipt.json','utf8'));
 if(receipt.sourceFingerprint!=='3f03bd76e7c7780ca72b8f2746b791d2bd89e153030d679feb7fd47079510f96')throw Error('EXACT_V36_RECEIPT_REQUIRED');
 const fonts=argv.filter(x=>x.startsWith('--font-asset=')).map(x=>x.slice(13));if(fonts.length!==1||!path.isAbsolute(fonts[0]))throw Error('ONE_EXPLICIT_FONT_REQUIRED');
 const output=path.join('/tmp/lilka-performance-implementation-20261021/startup-live-relocation/results',`editor-guest-three-cycles-${Date.now()}`);await mkdir(output,{recursive:true});await cp(new URL(import.meta.url),path.join(output,'editor-guest-three-cycles.mjs'));await cp(new URL('./common.mjs',import.meta.url),path.join(output,'common.mjs'));
 const environments=[],abort=new AbortController(),stop=()=>abort.abort(Error('EDITOR_CYCLES_INTERRUPTED'));process.on('SIGINT',stop);process.on('SIGTERM',stop);let result={status:'running',scope:'fast-three-cycle-real-native-editor-and-guest-functional-diagnostic-not-soak',output},primary;
 const deadline=setTimeout(()=>abort.abort(Error('EDITOR_CYCLES_10_MINUTE_DEADLINE')),600000);
 try{const run=await lane({appPath:path.join(WORKSPACE,'dist-electron-out/mac-arm64/Lilka.app'),buildProof:receipt,fontAssets:fonts,signal:abort.signal,registerEnvironment:e=>environments.push(e)},async context=>{
  const {environment,client,page,signal}=context,workspace=path.join(environment.paths.workspaces,'editor-three-cycles');await mkdir(workspace,{recursive:true});const project=await client.projectRouter.createProject.mutate({name:`Editor3 ${environment.runId}`,localFolderPath:workspace});const quality={fixtureScope:{projectId:project.id,workspace}},cycles=[];
  for(let cycle=1;cycle<=3;cycle++){
   signal.throwIfAborted();await page.evaluate(route=>{location.hash=route;},`#/projects/${project.id}/work`);await page.locator('.lk-work-aux-segment[data-view="files"] button').first().waitFor({state:'visible',timeout:20000});
   const editor=await verifyEditorRetention({...context,quality});const browser=await verifyGuestLifecycle({...context,quality},{download:false,audio:false});const residency=await page.evaluate(()=>({editors:document.querySelectorAll('.monaco-editor').length,guests:document.querySelectorAll('webview').length}));if(residency.editors||residency.guests)throw Error('EDITOR_CYCLES_RESIDENCY_NOT_ZERO');cycles.push({cycle,editor,browser,residency});await writeFile(path.join(environment.paths.artifacts,'editor-three-cycles.json'),JSON.stringify({status:cycle===3?'passed':'running',cycles},null,2));
  }
  return{status:'passed',cycles,fixtureScope:quality.fixtureScope,inference:await inferenceProof(environment.env.LILKA_DATABASE_PATH),providersConfigured:false,noModelConfiguredByLane:true,noAcpConfiguredByLane:true,networkDispatchMeasured:false,scope:'native editor/guest repeated lifecycle, not HTTP/ACP/one-minute cadence soak'};
 });result={...result,status:'passed',runId:run.report.runId,quality:run.report.quality,cleanup:run.report.cleanup};}
 catch(error){primary=error;result.status=abort.signal.aborted?'cancelled':'failed';result.error={name:error.name,message:String(error.message).slice(0,1024)};}
 finally{clearTimeout(deadline);process.removeListener('SIGINT',stop);process.removeListener('SIGTERM',stop);result.roots=[];for(let i=0;i<environments.length;i++){const env=environments[i],row={root:env.root,cleanupVerified:env.cleanupVerified===true};result.roots.push(row);try{await cp(env.paths.artifacts,path.join(output,`run-${i}-artifacts`),{recursive:true});if(row.cleanupVerified){await env.cleanup();row.dataCleanupPerformed=true;}else result.status='failed';}catch(error){result.status='failed';row.cleanupError=String(error.message).slice(0,256);}}await writeFile(path.join(output,'result.json'),JSON.stringify(result,null,2)+'\n');process.stdout.write(JSON.stringify({status:result.status,output})+'\n');}
 if(primary||result.status!=='passed')process.exitCode=1;return result;
}
if(import.meta.main)await main();
