import {watch} from 'node:fs';
import {readFile,readdir,lstat} from 'node:fs/promises';import path from 'node:path';
import {lane,seed,canonical,sameCanonical,summary,packageProof,countTree,waitFor,sha,bindSeededStage,inferenceProof,survivingStages} from './common.mjs';
async function ownedIdentity(supervisor,pid,expected){const rows=await supervisor.snapshot(),row=rows.find(row=>row.pid===pid);if(!row||!row.startTime||expected&&row.startTime!==expected.startTime)throw Error('LIVE_BACKEND_IDENTITY_UNPROVEN');return row;}
/** Actual public mutation materialization; explicitly NOT a bootstrap-interruption claim. */
export async function verifyLiveMaterialization(config){
 const run=await lane(config,async context=>{
  const {environment,supervisor,signal}=context,seeded=await seed(context.client,environment,{count:1,filesPerSkill:512,characters:512}),skill=seeded.skills[0];
  const before=await canonical(environment.env.LILKA_DATABASE_PATH),packagesBefore=await packageProof(environment.paths.data,seeded.projectId,seeded.skills);
  const endpoint=JSON.parse(await readFile(path.join(environment.paths.data,'runtime-endpoint.json'),'utf8')),identity=await ownedIdentity(supervisor,endpoint.pid);
  const skillsRoot=path.join(environment.paths.data,'skills'),old=new Set(await readdir(skillsRoot)),unboundStages=new Set();let omittedStageObservations=0;let stopped=false,watcher,timer,checking=false,stageProof,stageResolve,stageReject,mutationSettled=false,mutation;
  const staged=new Promise((resolve,reject)=>{stageResolve=resolve;stageReject=reject;});staged.catch(()=>{});
  const abort=()=>stageReject(signal.reason??Error('LIVE_ABORTED'));
  const inspect=async()=>{if(checking||stopped)return;checking=true;try{
   signal.throwIfAborted();for(const name of await readdir(skillsRoot)){if(old.has(name)||!name.startsWith('.lilka-skill-'))continue;const stage=path.join(skillsRoot,name),stat=await lstat(stage);if(!stat.isDirectory()||stat.isSymbolicLink())throw Error('LIVE_STAGE_IDENTITY_INVALID');
    const next=path.join(stage,'next');let files;try{files=await countTree(next);}catch(error){if(error.code==='ENOENT')continue;throw error;}if(!files)continue;const bound=await bindSeededStage(environment.paths.data,next,seeded.skills);if(!bound){if(unboundStages.size<16)unboundStages.add(sha(name));else omittedStageObservations++;continue;}
    await ownedIdentity(supervisor,endpoint.pid,identity);if(mutationSettled)throw Error('LIVE_MUTATION_ALREADY_SETTLED');
    process.kill(endpoint.pid,'SIGSTOP');stopped=true;
    const stable=await ownedIdentity(supervisor,endpoint.pid,identity);const {execFile}=await import('node:child_process');const {promisify}=await import('node:util');const {stdout}=await promisify(execFile)('/bin/ps',['-p',String(endpoint.pid),'-o','state='],{timeout:2000,maxBuffer:4096,env:{PATH:'/usr/bin:/bin',LANG:'C'}});if(!stdout.trim().includes('T'))throw Error('LIVE_BACKEND_NOT_STOPPED');
    const partialFiles=await countTree(next);if(partialFiles<=0||partialFiles>=skill.files.length+1)throw Error('LIVE_PARTIAL_PUBLICATION_NOT_OBSERVED');
    const unchanged=await packageProof(environment.paths.data,seeded.projectId,seeded.skills);if(unchanged.sha256!==packagesBefore.sha256)throw Error('LIVE_OLD_PUBLICATION_CHANGED_BEFORE_KILL');
    const confirmed=await bindSeededStage(environment.paths.data,next,seeded.skills);if(!confirmed||confirmed.skill.id!==bound.skill.id)throw Error('LIVE_STAGE_SEED_CHANGED');
    stageProof={...confirmed.binding,unboundStageIdentityHashes:[...unboundStages],omittedStageObservations,pid:endpoint.pid,startTime:stable.startTime,stage:path.relative(environment.paths.data,stage),partialFiles,expectedCompleteFiles:skill.files.length+1,signal:'SIGSTOP',oldPublicationUnchanged:true};stageResolve(stageProof);return;
   }
  }catch(error){stageReject(error);}finally{checking=false;}};
  watcher=watch(skillsRoot,()=>{void inspect();});timer=setInterval(()=>{void inspect();},5);const deadline=setTimeout(()=>stageReject(Error('LIVE_STAGE_NOT_OBSERVED_15S')),15000);signal.addEventListener('abort',abort,{once:true});
  let primaryError;try{
   mutation=context.client.skillRouter.createSkillFile.mutate({skillId:skill.id,path:'references/UNCOMMITTED.md',content:'PENDING_UNCOMMITTED_PRIVATE_π🙂'}).then(value=>{mutationSettled=true;return{state:'fulfilled',id:value?.id};},error=>{mutationSettled=true;return{state:'rejected',name:error.name,message:String(error.message).slice(0,256)};});
   await staged;watcher.close();clearInterval(timer);clearTimeout(deadline);
   let afterKill;const restarted=await context.restartApp({termination:'kill-owned',fixtureId:'actual-live-materialization-crash-v1',prepareStoppedDatabase:async()=>{
    // restartApp has already confirmed every observed owned PID exited.
    const rows=await supervisor.snapshot();if(rows.length)throw Error('POST_KILL_OWNED_REMAINS');const stage=path.join(environment.paths.data,stageProof.stage),partialFiles=await countTree(path.join(stage,'next'));
    if(partialFiles!==stageProof.partialFiles)throw Error('STOPPED_STAGE_CHANGED');sameCanonical(before,await canonical(environment.env.LILKA_DATABASE_PATH));afterKill={partialFiles,canonical:summary(before),actualSigkillRequested:true,allOwnedExited:true};return afterKill;
   }});stopped=false;
   const outcome=await waitFor(async()=>{if(!mutationSettled)throw Error('LIVE_RPC_NOT_SETTLED');return mutation;},signal,5000);if(outcome.state!=='rejected')throw Error('LIVE_INTERRUPTED_RPC_UNEXPECTEDLY_SUCCEEDED');
   sameCanonical(before,await canonical(environment.env.LILKA_DATABASE_PATH));const packagesAfter=await packageProof(environment.paths.data,seeded.projectId,seeded.skills);if(packagesAfter.sha256!==packagesBefore.sha256)throw Error('LIVE_RECOVERED_PACKAGE_CHANGED');
   const stagesAfterRecovery=await survivingStages(environment.paths.data);const diagnostics=await restarted.client.skillRouter.querySkillStartupDiagnostics.query();if(diagnostics.phases.some(phase=>phase.active||phase.sqlInFlight||phase.fsInFlight||phase.instrumentationFailed))throw Error('LIVE_RECOVERY_INCOMPLETE');
   await context.restartApp();sameCanonical(before,await canonical(environment.env.LILKA_DATABASE_PATH));const idempotent=await packageProof(environment.paths.data,seeded.projectId,seeded.skills);if(idempotent.sha256!==packagesBefore.sha256)throw Error('LIVE_SECOND_REOPEN_CHANGED');
   return{status:'passed',kind:'public-mutation-materialization-actual-SIGSTOP-SIGKILL',bootstrapInterrupted:false,stageProof,afterKill,mutationOutcome:outcome,canonical:summary(before),packagesBefore,packagesAfter,idempotent,stagesAfterRecovery,stagesAfterSecondBoot:await survivingStages(environment.paths.data),diagnostics,inference:await inferenceProof(environment.env.LILKA_DATABASE_PATH),noModelConfiguredByLane:true,noAcpConfiguredByLane:true};
  }catch(error){primaryError=error;throw error;}finally{watcher?.close();clearInterval(timer);clearTimeout(deadline);signal.removeEventListener('abort',abort);
   if(stopped){try{await ownedIdentity(supervisor,endpoint.pid,identity);process.kill(endpoint.pid,'SIGCONT');}catch(error){if(error.code!=='ESRCH'&&!String(error.message).includes('IDENTITY_UNPROVEN'))throw error;}}
   if(mutation){let rpcTimer;try{await Promise.race([mutation,new Promise((_,reject)=>{rpcTimer=setTimeout(()=>reject(Error('LIVE_RPC_SETTLEMENT_UNCONFIRMED')),5000);})]);}catch(error){throw primaryError?new AggregateError([primaryError,error],'LIVE_FAILURE_AND_RPC_CLEANUP'):error;}finally{clearTimeout(rpcTimer);}}
  }
 });return{status:'passed',quality:run.report.quality,cleanup:run.report.cleanup,runId:run.report.runId};
}
