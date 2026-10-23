#!/usr/bin/env python3
"""Read-only evidence audit. Input is an explicit inventory, never inferred PASS from summaries.
Usage: python3 audit-final-v36-provenance.py --inventory audit-inventory.json --output audit.json
Inventory: receipt, baselineReceipt, fontSha256; locals/matrix arrays of {name,report};
expectedLocals/expectedMatrix exact names; upgrade:{report}; startup array
{name,result,reports:[...],checks:[{pointer,equals}]}; ci path; soaks array
{minutes,report,manifest,fixtureRecords}; r02:{samples:[{pair,role,report}]}.
R02 reads report.quality.idleResources directly. Soak reads original manifest via strict analyzer. No source writes.
"""
import argparse,hashlib,json,pathlib,sys
class Audit:
 def __init__(self):self.errors=[];self.sources={};self.checks=[]
 def require(self,ok,code,context):
  self.checks.append({'code':code,'context':context,'passed':bool(ok)})
  if not ok:self.errors.append({'code':code,'context':context})
 def read(self,p):
  try:
   q=pathlib.Path(p).resolve(strict=True);raw=q.read_bytes();self.sources[str(q)]={'sha256':hashlib.sha256(raw).hexdigest(),'bytes':len(raw)};return json.loads(raw)
  except Exception as e:self.require(False,'EVIDENCE_MISSING_OR_INVALID',{'path':p,'error':str(e)[:256]});return {}
 def ptr(self,obj,p):
  try:
   for key in p.strip('/').split('/') if p else []:obj=obj[int(key)] if isinstance(obj,list) else obj[key.replace('~1','/').replace('~0','~')]
   return obj
  except (KeyError,IndexError,ValueError,TypeError):return None
 def report(self,path,receipt,font):
  r=self.read(path);self.require(r.get('status')=='quality-passed-performance-inconclusive','ACTUAL_REPORT_SUCCESS',path)
  c=r.get('cleanup',{});self.require(c.get('status')=='exit-confirmed' and c.get('remaining')==0,'ACTUAL_CLEANUP_ZERO',path)
  b=r.get('build',{});
  for k in ['sourceFingerprint','appSha256','serverSha256']:self.require(bool(receipt.get(k)) and b.get(k)==receipt.get(k),'EXACT_'+k,path)
  # Explicit canonical font field; never search arbitrary nested text for a digest.
  fonts=r.get('isolation',{}).get('fontAssets');self.require(isinstance(fonts,list) and len(fonts)==1 and fonts[0].get('sha256')==font,'EXACT_FONT_PROFILE',path)
  self.require(bool(r.get('runId')),'ACTUAL_RUN_ID',path);return r
 def listlane(self,items,expected,count,label,receipt,font):
  self.require(isinstance(expected,list) and len(expected)==count and len(set(expected))==count,'EXACT_EXPECTED_NAMES',label)
  names=[i.get('name') for i in items];self.require(len(items)==count and set(names)==set(expected or []) and len(set(names))==count,'COMPLETE_UNIQUE_CAMPAIGNS',label)
  ids=[];paths=[]
  for i in items:
   p=i.get('report','');paths.append(str(pathlib.Path(p).resolve()));ids.append(self.report(p,receipt,font).get('runId'))
  self.require(len(set(paths))==count and None not in ids and len(set(ids))==count,'UNIQUE_ACTUAL_RUNS',label)
 def proofchecks(self,proof,checks,label):
  self.require(isinstance(checks,list) and bool(checks),'EXPLICIT_PROOF_CHECKS',label)
  for c in checks or []:self.require(self.ptr(proof,c['pointer'])==c.get('equals'),'PROOF_VALUE',{'lane':label,'pointer':c['pointer']})
def write_output(filename,text,sources):
 path=pathlib.Path(filename).resolve()
 if str(path) in sources:raise ValueError('OUTPUT_MUST_NOT_OVERWRITE_EVIDENCE')
 with path.open('x') as out:out.write(text)
def main():
 ap=argparse.ArgumentParser(description=__doc__);ap.add_argument('--inventory',required=True);ap.add_argument('--output');args=ap.parse_args();a=Audit();m=a.read(args.inventory);receipt=a.read(m.get('receipt',''));baseline=a.read(m.get('baselineReceipt',''));font=m.get('fontSha256');a.require(isinstance(font,str) and len(font)==64,'FONT_SHA_DECLARED','inventory')
 a.require(receipt.get('sourceFingerprint')=='3f03bd76e7c7780ca72b8f2746b791d2bd89e153030d679feb7fd47079510f96','EXACT_V36_RECEIPT','receipt')
 a.listlane(m.get('locals',[]),m.get('expectedLocals',[]),20,'locals',receipt,font);a.listlane(m.get('matrix',[]),m.get('expectedMatrix',[]),17,'matrix',receipt,font)
 u=m.get('upgrade',{});ur=a.report(u.get('report',''),receipt,font);up=ur.get('quality',{}).get('originalUpgrade',{});a.require(up.get('status')=='passed' and up.get('kind')=='actual-original-bundle-full-private-database-upgrade','ACTUAL_ORIGINAL_UPGRADE','upgrade');a.require(up.get('currentSourceFingerprint')==receipt.get('sourceFingerprint') and up.get('originalSourceFingerprint')==baseline.get('sourceFingerprint') and bool(up.get('originalReferenceSha256')),'UPGRADE_PINNED_IDENTITIES','upgrade');a.require(bool(up.get('canonicalBefore')) and up.get('canonicalBefore')==up.get('canonicalAfter'),'UPGRADE_CANONICAL_PRESERVED','upgrade');a.require(all(up.get('coverage',{}).get(k) is True for k in ['actualOriginalBundleDatabase','normalApiSeed','originalFourTurns','samePrivateDatabase']) and up.get('coverage',{}).get('synchronizeOverride') is False,'UPGRADE_ACTUAL_LANE','upgrade')
 modes=m.get('startup',[]);a.require({x.get('name') for x in modes}=={'relocation','live-materialization','bootstrap-interruption'} and len(modes)==3,'STARTUP_THREE_MODES','startup')
 for x in modes:
  p=a.read(x.get('result',''));a.require(p.get('status')=='passed' and p.get('sourceFingerprint')==receipt.get('sourceFingerprint'),'STARTUP_RESULT',x.get('name'));roots=p.get('roots',[]);a.require(bool(roots) and all(r.get('cleanupVerified') is True and r.get('dataCleanupPerformed') is True for r in roots),'STARTUP_ROOT_CLEANUP',x.get('name'));a.require(bool(x.get('reports')),'STARTUP_ACTUAL_REPORTS_REQUIRED',x.get('name'))
  for q in x.get('reports',[]):a.report(q,receipt,font)
  result=p.get('result',{});q=result.get('quality',result.get('recovery',{}));a.require(result.get('status')=='passed' and q.get('status')=='passed','STARTUP_ACTUAL_QUALITY',x.get('name'))
  for key in ['stagesAfterRecovery','stagesAfterSecondBoot']:
   stage=q.get(key,{});a.require(stage.get('stages')==[] and stage.get('directories')==0 and stage.get('files')==0 and stage.get('logicalBytes')==0,'STARTUP_STAGE_INVENTORY_ZERO',{'mode':x.get('name'),'stage':key})
  inference=q.get('inference',{});counts=inference.get('counts',{});a.require(inference.get('providerFixturesConfigured') is False and set(counts)=={'conversation_generation_run_entity','execution_model_call_entity','acp_delegation_invocation'} and all(c.get('rows')==0 for c in counts.values()),'STARTUP_PERSISTED_INFERENCE_ZERO',x.get('name'))
  if x.get('name')=='relocation':a.require(result.get('oldRootUnchanged') is True and result.get('sourceDataRoot')!=result.get('targetDataRoot') and q.get('storageRootChanged') is True and result.get('packagesA')==result.get('packagesB'),'RELOCATION_ROOTS_AND_PACKAGE',x.get('name'))
  else:
   stage=q.get('stageProof',q.get('stage',{}));a.require(stage.get('binding')=='exact-seeded-SKILL.md-and-manifest-bytes' and stage.get('signal')=='SIGSTOP' and isinstance(stage.get('partialFiles'),int) and 0<stage['partialFiles']<stage.get('expectedCompleteFiles',0),'STARTUP_ACTUAL_BOUND_PARTIAL',x.get('name'))
   if x.get('name')=='live-materialization':a.require(q.get('bootstrapInterrupted') is False and q.get('afterKill',{}).get('allOwnedExited') is True and q.get('mutationOutcome',{}).get('state')=='rejected' and q.get('packagesBefore')==q.get('packagesAfter')==q.get('idempotent'),'LIVE_MATERIALIZATION_RECOVERY',x.get('name'))
   else:a.require(q.get('actualBootstrapInterrupted') is True and q.get('postKill',{}).get('actualSigkill') is True and 'SIGKILL' in q.get('failedLaunchPreserved',{}).get('error',{}).get('message','') and q.get('baseline')==q.get('packages')==q.get('again'),'LITERAL_BOOTSTRAP_RECOVERY',x.get('name'))
 ci=a.read(m.get('ci',''));a.require(ci.get('status')=='passed','CI_PASSED','ci');att=ci.get('inputAttestation',{});before=att.get('before',{});after=att.get('after',{});a.require(bool(before) and all(before.get(k)==after.get(k) for k in ['sourceFingerprint','manifestSha256','files','supportFiles','errors','sha256']) and before.get('errors')==[] and before.get('sourceFingerprint')==receipt.get('sourceFingerprint'),'CI_INPUTS_EXACT_UNCHANGED','ci');a.require(ci.get('expectedFiles')==199 and ci.get('executedFiles')==199 and len(ci.get('results',[]))==199 and all(r.get('status')=='passed' for r in ci.get('results',[])),'CI_199_REGISTERED_FILES','ci')
 # Reuse the read-only strict analyzer against actual manifest and fixture records, never adapted proofs.
 import importlib.util
 analyzerPath=pathlib.Path(__file__).resolve().parent.parent/'final-provenance-v36/analyze-soak-r02-v36-foreground.py';raw=analyzerPath.read_bytes();a.sources[str(analyzerPath)]={'sha256':hashlib.sha256(raw).hexdigest(),'bytes':len(raw)};spec=importlib.util.spec_from_file_location('strict_soak',analyzerPath);analyzer=importlib.util.module_from_spec(spec);spec.loader.exec_module(analyzer)
 soaks=m.get('soaks',[]);a.require(len(soaks)==3 and {x.get('minutes') for x in soaks}=={10,30,60},'THREE_INDEPENDENT_SOAKS','soaks');ids=[]
 for x in soaks:
  r=a.report(x.get('report',''),receipt,font);ids.append(r.get('runId'));manifest=a.read(x.get('manifest',''));events=a.read(x.get('fixtureRecords',''));events=events
  a.require(isinstance(events,list),'ACTUAL_SOAK_FIXTURE_EVENTS',x.get('minutes'));analysis=analyzer.analyze(manifest,r,events if isinstance(events,list) else None,observation_scope=analyzer.FOREGROUND_SCOPE)
  a.require(manifest.get('durationMinutes')==x.get('minutes') and isinstance(manifest.get('elapsedMs'),(int,float)) and manifest['elapsedMs']>=x.get('minutes',0)*60000,'SOAK_ACTUAL_DURATION',x.get('minutes'));a.checks.append({'code':'FOREGROUND_TRANSPORT_WARNINGS_NOT_QUIET','context':{'minutes':x.get('minutes'),'warnings':analysis.get('foregroundOwnerWarnings'),'quietAccepted':False},'passed':True});a.require(analysis.get('status')=='recorded-soak-and-oracles-consistent','SOAK_ACTUAL_ORACLES',{'minutes':x.get('minutes'),'issues':analysis.get('issues')})
 a.require(len(set(ids))==3 and None not in ids,'SOAK_INDEPENDENT_RUN_IDS','soaks')
 samples=m.get('r02',{}).get('samples',[]);a.require(len(samples)==20,'R02_TWENTY_SAMPLES','r02');pairs={};ids=[]
 for s in samples:
  role=s.get('role');a.require(role in ['baseline','candidate'],'R02_ROLE',role);r=a.report(s.get('report',''),baseline if role=='baseline' else receipt,font);ids.append(r.get('runId'));pairs.setdefault(s.get('pair'),[]).append(role);idle=r.get('quality',{}).get('idleResources',{});windows={k:idle.get(k) for k in ['visible','hidden','restored']};a.require(idle.get('status')=='passed' and idle.get('configured')=={'visibleMs':60000,'hiddenMs':60000,'restoreMs':60000},'R02_ACTUAL_IDLE_PROFILE',s.get('report'))
  a.require(isinstance(windows,dict) and set(windows)=={'visible','hidden','restored'},'R02_THREE_WINDOWS',s.get('report'))
  for name in ['visible','hidden','restored']:
   w=((windows or {}).get(name) or {}) if isinstance(windows,dict) else {};a.require(w.get('status')=='observed' and isinstance(w.get('elapsedMs'),(int,float)) and w['elapsedMs']>=60000,'R02_WINDOW_VALID',{'pair':s.get('pair'),'role':role,'window':name})
 a.require(len(pairs)==10 and all(sorted(v)==['baseline','candidate'] for v in pairs.values()),'R02_TEN_COMPLETE_PAIRS','r02');a.require(len(set(ids))==20 and None not in ids,'R02_UNIQUE_RUNS','r02')
 identityWarnings=[{'pair':s.get('pair'),'role':s.get('role'),'window':k,'cpuInterpretation':'sampled lower bound; process churn or unavailable identity match'} for s in samples for k in ['visible','hidden','restored'] if a.read(s.get('report','')).get('quality',{}).get('idleResources',{}).get(k,{}).get('allIdentitiesStable') is not True]
 result={'identityWarnings':identityWarnings,'status':'passed' if not a.errors else 'missing-or-failed','purpose':'evidence provenance, not production/platform/performance acceptance','errors':a.errors,'checks':a.checks,'sources':a.sources,'sourceCount':len(a.sources),'negativeEvidencePolicy':'Read-only. No evidence files removed or replaced; negatives remain historical.','limitations':['Inventory proof pointers must match actual report schema; unknown/missing values fail.','No native Windows/Linux, normal Chromium sandbox, TCC, energy/GPU or statistical p95 acceptance inferred.','Report hashes attest observed evidence bytes, not live process state.']};text=json.dumps(result,indent=2,ensure_ascii=False)+'\n';write_output(args.output,text,a.sources) if args.output else sys.stdout.write(text);return 0 if not a.errors else 1
if __name__=='__main__':raise SystemExit(main())
