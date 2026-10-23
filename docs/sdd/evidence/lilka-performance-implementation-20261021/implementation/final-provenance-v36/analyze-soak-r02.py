#!/usr/bin/env python3
"""Read-only soak evidence analysis. Never samples/kills processes or edits its inputs."""
import argparse, collections, datetime, hashlib, json, math, pathlib, statistics, sys
MIB=1048576
LIMITATIONS=[
 'Descriptive observations of this workload/build only; no proof of absence/presence of a leak.',
 'Native/resource snapshots are collected in onCycle before editor/browser route teardown. Cycle-end offset is a proxy for their time, not an exact native sample timestamp; later residency/SQLite checks are separate observations.',
 'No p95/p99 or statistical production acceptance is inferred from cycle count or a single soak.',
 'Summed RSS/physical footprint is not exclusive physical RAM; identities, process churn, GC and caches can change sums.',
 'Polling misses intermediate peaks and exited processes. Stage peakBytes is a cumulative accounting high-water mark, not a per-cycle physical heap peak.',
 'Logical storage growth can be intentional durable retention; logical bytes/rows are not SQLite/WAL/index/filesystem size.',
 'Only fields actually recorded are analyzed. Missing metrics/cleanup are unavailable, never silently zero.',
 'Runtime/CDP heap and DOM counters do not imply exclusive physical RAM or leak classification. Metrics absent in older runs remain unavailable.',
 'Nonzero retained conversationLive/aggregate bytes may be intentional ring retention; journal/channels/replay/runRetention/dialogue require separate owner-idle evidence.',
]
def number(v):return isinstance(v,(float,int)) and not isinstance(v,bool) and math.isfinite(v)
def load(path,required=False):
 if path is None:return None,None
 path=pathlib.Path(path).resolve()
 if not path.exists():
  if required:raise ValueError('Evidence missing: '+str(path))
  return None,None
 if path.stat().st_size>128*1024*1024:raise ValueError('Evidence exceeds bounded 128 MiB analysis limit: '+str(path))
 raw=path.read_bytes();return json.loads(raw),{'path':str(path),'sha256':hashlib.sha256(raw).hexdigest(),'bytes':len(raw)}
def describe(points,unit):
 valid=[(t,v) for t,v in points if number(t) and number(v)]
 out={'unit':unit,'samples':len(valid),'missingSamples':len(points)-len(valid)}
 if not valid:return {**out,'status':'unavailable'}
 values=[v for _,v in valid];out.update(status='descriptive-only',minimum=min(values),maximum=max(values),median=statistics.median(values))
 if len(valid)>=10:
  first=[v for _,v in valid[:5]];last=[v for _,v in valid[-5:]]
  out['first5Median']=statistics.median(first);out['last5Median']=statistics.median(last);out['lastMinusFirstMedian']=out['last5Median']-out['first5Median']
 else:out['first5VsLast5']={'status':'insufficient-nonoverlapping-samples','required':10}
 if len(valid)>=2:
  xs=[t/60000 for t,_ in valid];xm=statistics.mean(xs);ym=statistics.mean(values);den=sum((x-xm)**2 for x in xs)
  out['olsSlopePerMinute']=sum((x-xm)*(y-ym) for x,y in zip(xs,values))/den if den else None
  out['slopeMeaning']='Descriptive OLS versus cycle end offset, not causal inference or leak classification.'
 return out

def analyze(manifest,report=None,fixture_events=None):
 issues=[];cycles=manifest.get('cycles',[]);completed=manifest.get('completedCycles');duration=manifest.get('durationMinutes');expected_cycles=duration if isinstance(duration,int) else None
 if completed!=len(cycles):issues.append('COMPLETED_CYCLE_COUNT_MISMATCH')
 if [c.get('cycle') for c in cycles]!=list(range(1,len(cycles)+1)):issues.append('CYCLE_IDENTITIES_NOT_CONTIGUOUS')
 if manifest.get('status')=='passed' and completed!=expected_cycles:issues.append('PASSED_WITH_INCOMPLETE_CYCLES')
 points=collections.defaultdict(list);rows=[]
 for c in cycles:
  i=c.get('cycle');end=(c['startedOffsetMs']+c['elapsedMs']) if number(c.get('startedOffsetMs')) and number(c.get('elapsedMs')) else None;supp=c.get('supplemental',{});res=supp.get('resources',{});native=res.get('processes',{});procs=native.get('processes',[])
  native_errors=native.get('processErrors',[]);sums={}
  for field,label in [('rssBytes','summedRssMiB'),('physicalFootprintBytes','summedPhysicalFootprintMiB')]:
   complete=native.get('status')=='available' and bool(procs) and not native_errors and all(number(p.get(field)) for p in procs)
   value=sum(p[field] for p in procs)/MIB if complete else None;sums[label]=value;points[label].append((end,value))
  g=res.get('generation',{});streams=g.get('streams',{});stage={}
  backend=g.get('backendProcessMemory',{}); renderer=res.get('rendererMemory',{}); runtime={}
  for name in ['rss','heapUsed','heapTotal','external','arrayBuffers']:
   value=backend.get(name) if backend.get('status')=='available' else None
   points['backendRuntime.'+name+'MiB'].append((end,value/MIB if number(value) else None))
  heap=renderer.get('heap',{}); dom=renderer.get('dom',{})
  for name in ['usedSize','totalSize','embedderHeapUsedSize','backingStorageSize']:
   value=heap.get('bytes',{}).get(name) if heap.get('status')=='available' else None
   points['rendererHeap.'+name+'MiB'].append((end,value/MIB if number(value) else None))
  for name in ['documents','nodes','jsEventListeners']:
   value=dom.get(name) if dom.get('status')=='available' else None
   points['rendererDom.'+name].append((end,value if number(value) else None))
  runtime={'backend':backend or {'status':'unavailable'},'renderer':renderer or {'status':'unavailable'}}
  for name,v in streams.items():
   if not isinstance(v,dict) or not any(k in v for k in ['usedBytes','peakBytes','maxBytes']):continue
   stage[name]={k:v.get(k) for k in ['usedBytes','peakBytes','maxBytes','liveScopes','liveQuestions'] if k in v}
   points['streams.'+name+'.usedBytes'].append((end,v.get('usedBytes')));points['streams.'+name+'.peakBytes'].append((end,v.get('peakBytes')))
   if number(v.get('usedBytes')) and number(v.get('maxBytes')) and v['usedBytes']>v['maxBytes']:issues.append(f'CYCLE_{i}_{name}_OVER_CAP')
  stores={k:g.get(k) for k in ['storage','dialogueStorage']}
  for name,v in stores.items():
   if isinstance(v,dict):
    for field in ['logicalBytes','logicalRows']:points[name+'.'+field].append((end,v.get(field)))
  http=c.get('fixture',{});sqlite=c.get('sqlite',{});acp=supp.get('acp');after=c.get('residency',{}).get('afterCleanup');idle={}
  if isinstance(i,int) and any(http.get(k)!=i*2 for k in ['accepted','completed']):issues.append(f'CYCLE_{i}_HTTP_PREFIX_COUNT')
  if http.get('unexpected')!=0:issues.append(f'CYCLE_{i}_HTTP_UNEXPECTED_OR_UNAVAILABLE')
  if sqlite.get('activeRuns')!=0:issues.append(f'CYCLE_{i}_ACTIVE_RUNS_NONZERO_OR_UNAVAILABLE')
  if not isinstance(after,dict) or after.get('guests')!=[] or after.get('editors')!=0:issues.append(f'CYCLE_{i}_RESIDENCY_NOT_CLEAN_OR_UNAVAILABLE')
  for name in ['channels','journal','replay','runRetention','dialogue']+[name for name in ['contextSource','acpRawReader'] if name in streams]:
   value=streams.get(name,{}).get('usedBytes');idle[name]={'status':'observed-zero' if value==0 else 'observed-nonzero-needs-owner-context' if number(value) else 'unavailable','usedBytes':value}
  if 'transport' in streams:
   t=streams['transport'];observer=g.get('observerRequest');allowed=observer.get('reservedBytesAtSnapshot') if isinstance(observer,dict) else None;metadata=t.get('liveConnectionMetadataBytes')
   transport_ok=number(allowed) and number(metadata) and t.get('activeResultOwners')==0 and t.get('queuedPackets')==0 and t.get('usedBytes')==allowed+metadata
   idle['transport']={'status':'observed-zero' if transport_ok else 'observed-nonzero-needs-owner-context','rawUsedBytes':t.get('usedBytes'),'observerRequest':observer,'liveConnectionMetadataBytes':metadata,'activeResultOwners':t.get('activeResultOwners'),'queuedPackets':t.get('queuedPackets'),'meaning':'zero non-observer payload; raw stage preserved, live connection metadata explicit'}
  in_flight='observed-zero' if sqlite.get('activeRuns')==0 and all(v['status']=='observed-zero' for v in idle.values()) else 'observed-nonzero' if sqlite.get('activeRuns',0)!=0 or any(v['status']=='observed-nonzero-needs-owner-context' for v in idle.values()) else 'unavailable'
  if in_flight=='observed-nonzero':issues.append(f'CYCLE_{i}_OWNER_STAGE_NOT_IDLE')
  if acp is not None:
   events=acp.get('events',[]);bad=[e.get('type') for e in events if e.get('type') in ['protocol-error','control-error']]
   prompts=sum(e.get('type')=='request' and e.get('method')=='session/prompt' for e in events)
   acp_summary={'status':acp.get('status'),'accepted':len(acp.get('acceptedSequence',[])),'prompts':prompts,'errors':bad}
   if acp_summary['accepted']!=2 or prompts!=2 or bad or acp.get('status')!='passed':issues.append(f'CYCLE_{i}_ACP_COUNTS_OR_STATUS')
  else:acp_summary={'status':'unavailable'}
  points['cycleElapsedMs'].append((end,c.get('elapsedMs')))
  rows.append({'cycle':i,'cycleEndOffsetMs':end,'elapsedMs':c.get('elapsedMs'),'native':{'status':native.get('status','unavailable'),'processCount':len(procs),'identities':[{'pid':p.get('pid'),'startTime':p.get('startTime')} for p in procs],**sums,'errors':native_errors},'logicalStreams':stage,'runtimeMemory':runtime,'logicalStorage':stores,'httpCumulative':http,'acp':acp_summary,'sqlite':sqlite,'afterRouteCleanup':after,'ownerIdleObservations':idle,'inFlightConclusion':in_flight})
 checkpoints=[];expected_minutes=[x for x in [10,30,60] if number(duration) and x<=duration]
 seen_minutes=set()
 for c in manifest.get('checkpoints',[]):
  minute=c.get('minute');scheduled=minute*60000 if number(minute) else None;observed=c.get('observedOffsetMs');supervisor=c.get('supervisor',{});team=supervisor.get('team',{});result=team.get('team',{});events=team.get('events',[]);durable=result.get('durable',{});coverage=result.get('coverage',{})
  valid=minute in expected_minutes and c.get('name')==f'SC32-{minute}min' and c.get('scheduledOffsetMs')==scheduled and number(observed) and observed>=scheduled
  if not valid:issues.append('CHECKPOINT_IDENTITY_OR_TIMING_INVALID')
  if minute in seen_minutes:issues.append(f'CHECKPOINT_{minute}_DUPLICATE')
  seen_minutes.add(minute)
  # This is the versioned SC32 checkpoint lane: parent, leader, four workers, synthesis.
  workers=4;expected_turns=['parent-delegates','leader-delegates']+[f'worker-{i}' for i in range(1,workers+1)]+['leader-synthesizes','parent-synthesizes']
  event_counts=dict(collections.Counter(e.get('type','unknown') for e in events));accepted=collections.Counter(e.get('turnId') for e in events if e.get('type')=='accepted');finished=collections.Counter(e.get('turnId') for e in events if e.get('type')=='completed');expected=collections.Counter(expected_turns)
  team_failures=[]
  if team.get('status')!='passed' or result.get('status')!='passed':team_failures.append('STATUS_MISSING_OR_FAILED')
  if team.get('minute')!=minute or team.get('fixtureOnly') is not True:team_failures.append('IDENTITY_OR_FIXTURE_SCOPE')
  if coverage.get('parallelWorkers')!=workers or coverage.get('team') is not True or coverage.get('realHttpAdapter') is not True:team_failures.append('EXPECTED_PARALLEL4_LANE_MISSING')
  if accepted!=expected or finished!=expected:team_failures.append('REQUEST_OR_COMPLETION_IDENTITIES')
  if any(event_counts.get(k,0) for k in ['unexpected','cancelled','disconnected','error-response','protocol-error','control-error']):team_failures.append('FIXTURE_FAILURE')
  worker_ids=durable.get('workerIds',[]);identities=[durable.get('parentId'),durable.get('leaderId')]+worker_ids
  if durable.get('conversations')!=workers+2 or durable.get('completedResults')!=workers+2 or durable.get('completedReceipts')!=workers+1 or len(worker_ids)!=workers or any(not isinstance(x,str) or not x for x in identities) or len(set(identities))!=workers+2:team_failures.append('DURABLE_COUNTS_OR_IDENTITIES')
  if team_failures:issues.extend(f'CHECKPOINT_{minute}_TEAM_{x}' for x in team_failures)
  count=c.get('completedCycles');http=c.get('fixture',{});sqlite=c.get('sqlite',{});residency=c.get('afterSupplementalResidency')
  if not isinstance(count,int) or count<minute or count>len(cycles) or any(http.get(k)!=count*2 for k in ['accepted','completed']) or http.get('unexpected')!=0:issues.append(f'CHECKPOINT_{minute}_MAIN_FIXTURE_COUNTS')
  if sqlite.get('activeRuns')!=0:issues.append(f'CHECKPOINT_{minute}_ACTIVE_RUNS_NONZERO_OR_MISSING')
  if not isinstance(residency,dict) or residency.get('guests')!=[] or residency.get('editors')!=0:issues.append(f'CHECKPOINT_{minute}_RESIDENCY_MISSING_OR_NOT_CLEAN')
  resources=supervisor.get('resources',{});generation=resources.get('generation',{});stages=generation.get('streams',{});idle={}
  for name in ['channels','journal','replay','runRetention','dialogue']+[name for name in ['contextSource','acpRawReader'] if name in stages]:
   v=stages.get(name,{});okay=all(number(v.get(k)) for k in ['usedBytes','peakBytes','maxBytes']) and v['usedBytes']==0 and v['peakBytes']<=v['maxBytes']
   if name=='dialogue':okay=okay and v.get('liveScopes')==0 and v.get('liveQuestions')==0
   idle[name]={'status':'observed-zero' if okay else 'missing-or-nonzero-or-over-cap',**{k:v.get(k) for k in ['usedBytes','peakBytes','maxBytes','liveScopes','liveQuestions'] if k in v}}
   if not okay:issues.append(f'CHECKPOINT_{minute}_{name}_NOT_IDLE_OR_UNAVAILABLE')
  if 'transport' in stages:
   t=stages['transport'];observer=generation.get('observerRequest');allowed=observer.get('reservedBytesAtSnapshot') if isinstance(observer,dict) else None;metadata=t.get('liveConnectionMetadataBytes')
   okay=number(allowed) and number(metadata) and t.get('activeResultOwners')==0 and t.get('queuedPackets')==0 and t.get('usedBytes')==allowed+metadata
   idle['transport']={'status':'observed-zero' if okay else 'missing-or-nonzero-or-over-cap','rawUsedBytes':t.get('usedBytes'),'observerRequest':observer,'liveConnectionMetadataBytes':metadata,'activeResultOwners':t.get('activeResultOwners'),'queuedPackets':t.get('queuedPackets')}
   if not okay:issues.append(f'CHECKPOINT_{minute}_transport_NOT_IDLE_OR_UNAVAILABLE')
  native=resources.get('processes',{});procs=native.get('processes',[]);native_summary={'status':native.get('status','unavailable'),'processCount':len(procs),'errors':native.get('processErrors',[])}
  for field,key in [('rssBytes','summedRssMiB'),('physicalFootprintBytes','summedPhysicalFootprintMiB')]:native_summary[key]=sum(p[field] for p in procs)/MIB if native.get('status')=='available' and procs and not native.get('processErrors') and all(number(p.get(field)) for p in procs) else None
  checkpoints.append({'name':c.get('name'),'minute':minute,'scheduledOffsetMs':c.get('scheduledOffsetMs'),'observedOffsetMs':observed,'delayMs':observed-scheduled if number(observed) and number(scheduled) else None,'completedCycles':count,'fixture':http,'sqlite':sqlite,'teamStatus':team.get('status','unavailable'),'teamResultStatus':result.get('status','unavailable'),'teamOracle':{'status':'consistent' if not team_failures else 'failed-or-unavailable','lane':'SC32-checkpoint-parent-leader-parallel4','failures':team_failures,'durable':durable,'expectedRequests':len(expected_turns),'acceptedIdentities':dict(accepted),'completedIdentities':dict(finished)},'teamEventCounts':event_counts,'resources':{'native':native_summary,'logicalStreams':{k:v for k,v in stages.items() if isinstance(v,dict)},'logicalStorage':{k:generation.get(k) for k in ['storage','dialogueStorage']},'ownerIdleObservations':idle},'afterSupplementalResidency':residency,'identityAndTimingValid':valid})
 missing=[x for x in expected_minutes if x not in [c.get('minute') for c in checkpoints]]
 if manifest.get('status')=='passed' and missing:issues.append('PASSED_WITH_MISSING_CHECKPOINTS')
 cleanup=(report or {}).get('cleanup');cleanup_state='observed-zero-owned' if isinstance(cleanup,dict) and cleanup.get('status')=='exit-confirmed' and cleanup.get('remaining')==0 else 'nonzero-or-unavailable'
 if manifest.get('status')=='passed' and report and report.get('status')!='quality-passed-performance-inconclusive':issues.append('PACKAGED_REPORT_NOT_QUALITY_PASSED')
 if manifest.get('status')=='passed' and report and cleanup_state!='observed-zero-owned':issues.append('FINAL_OWNED_CLEANUP_NOT_CONFIRMED')
 counts=None
 if isinstance(fixture_events,list):
  counts=dict(collections.Counter(e.get('type','unknown') for e in fixture_events));expected=len(cycles)*2
  if any(counts.get(k,0)!=expected for k in ['accepted','completed']):issues.append('FINAL_MAIN_FIXTURE_COUNTS')
  if any(counts.get(k,0) for k in ['unexpected','cancelled','disconnected','error-response']):issues.append('FINAL_MAIN_FIXTURE_OUTCOME_FAILURE')
 terminal=manifest.get('status') in ['passed','failed','cancelled']
 verified=manifest.get('status')=='passed' and not issues and cleanup_state=='observed-zero-owned' and counts is not None
 return {'analysisKind':'descriptive-evidence-review-not-acceptance-gate','observationDomains':{'resourceCounters':'onCycle callback before editor/browser actions','routeResidencyAndSqlite':'later end-of-cycle checks','slopeTime':'cycle end offset proxy in orchestrator clock','cleanup':'final packaged report if available'},'status':'recorded-soak-and-oracles-consistent' if verified else 'recorded-issue' if issues else 'incomplete-or-unavailable','observedManifestStatus':manifest.get('status'),'terminalManifest':terminal,'durationMinutes':duration,'elapsedMs':manifest.get('elapsedMs'),'completedCycles':completed,'expectedCycles':expected_cycles,'recordedFailure':manifest.get('failure'),'issues':issues,'checkpoints':checkpoints,'missingCheckpoints':missing,'mainFixtureEventCounts':counts,'finalCleanup':{'status':cleanup_state,'evidence':cleanup},'reportStatus':(report or {}).get('status','unavailable'),'sourceFingerprint':(report or {}).get('build',{}).get('sourceFingerprint'),'perCycle':rows,'descriptiveMetrics':{k:describe([(row['cycleEndOffsetMs'],dict(v).get(row['cycleEndOffsetMs'])) for row in rows],'MiB' if 'MiB' in k else 'count' if k.startswith('rendererDom.') else 'rows' if k.endswith('Rows') else 'ms' if k=='cycleElapsedMs' else 'bytes') for k,v in points.items()},'limitations':LIMITATIONS}

def markdown(result):
 lines=['# Soak — análise descritiva', '',f"Estado do manifesto: `{result['observedManifestStatus']}`; análise: `{result['status']}`.",f"Ciclos: {result['completedCycles']}/{result['expectedCycles']}; cleanup: `{result['finalCleanup']['status']}`.",'','| Métrica | n | Mediana primeiros 5 | Mediana últimos 5 | Delta | Inclinação/min | Máximo | Unidade |','|---|---:|---:|---:|---:|---:|---:|---|']
 def fmt(x):return 'indisponível' if x is None else f'{x:.4f}' if isinstance(x,float) else str(x)
 for name,m in result['descriptiveMetrics'].items():lines.append('| '+' | '.join([name,str(m['samples']),fmt(m.get('first5Median')),fmt(m.get('last5Median')),fmt(m.get('lastMinusFirstMedian')),fmt(m.get('olsSlopePerMinute')),fmt(m.get('maximum')),m['unit']])+' |')
 lines+=['','Problemas registrados: '+(', '.join(result['issues']) or 'nenhum nas verificações disponíveis; campos ausentes continuam indisponíveis')+'.','','Limitações:']+['- '+x for x in result['limitations']]
 return '\n'.join(lines)+'\n'
def main():
 parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('manifest');parser.add_argument('--report');parser.add_argument('--fixture-events');parser.add_argument('--output-json');parser.add_argument('--output-md');args=parser.parse_args()
 manifest_path=pathlib.Path(args.manifest).resolve();m,mi=load(manifest_path,True);r,ri=load(args.report or manifest_path.with_name('packaged-report.json'));events,ei=load(args.fixture_events or manifest_path.with_name('soak-fixture-events.json'))
 result=analyze(m,r,events);result['analyzedAtUtc']=datetime.datetime.now(datetime.timezone.utc).isoformat();result['inputs']=[x for x in [mi,ri,ei] if x]
 inputs={x['path'] for x in result['inputs']};encoded=json.dumps(result,ensure_ascii=False,indent=2)+'\n'
 for filename,content in [(args.output_json,encoded),(args.output_md,markdown(result))]:
  if filename:
   target=pathlib.Path(filename).resolve()
   if str(target) in inputs:raise ValueError('Output must not overwrite input evidence')
   with target.open('x',encoding='utf8') as out:out.write(content)
 if not args.output_json:sys.stdout.write(encoded)
if __name__=='__main__':
 try:main()
 except Exception as error:print(json.dumps({'status':'analysis-error','error':str(error)}),file=sys.stderr);sys.exit(2)
