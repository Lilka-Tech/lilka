#!/usr/bin/env python3
"""Metadata-only inventory builder; never launches apps/tests or changes evidence.
Run after controller completion: python3 create-final-v36-audit-inventory.py --output ABS_NEW_JSON
Then run audit-final-v36-provenance.py separately. Missing gates remain explicitly missing.
"""
import argparse,json,pathlib,hashlib,re
W=pathlib.Path('/tmp/lilka-performance-implementation-20261021')
MATRIX=['dialogue-interruptions','storage-quota','dialogue','workflow','router','bounded-replay','crash-matrix','fanout1','fanout4','fanout16','fanout40','two-teams40','queued-cancel','startup-small','startup-representative','startup-large','expanded']
LOCALS=['paired-cancel','inline-child-restart','native-session-download','storage-pressure','storage-physical-full','replay-intralot','acp-lifecycle','acp-policy','acp-native-pressure','history100','history1000','history10000','long-mixed-details','dual-task-observers','workflow-branch','delegation-grants','watcher-ui','team-boundaries','catalog-scope','markdown-fragmented']
FONT='662a196d58f1183bf2d77428b6d5283fe3f45161ab021bea4036bc98e5cac016'
def read(p):
 try:
  p=pathlib.Path(p).resolve(strict=True)
  if p.stat().st_size>8*1024*1024:return None
  return json.loads(p.read_text())
 except (OSError,ValueError,UnicodeError):return None

def main():
 ap=argparse.ArgumentParser(description=__doc__);ap.add_argument('--output',required=True);a=ap.parse_args();receiptPath=W/'candidate-v36-build-receipt.json';receipt=read(receiptPath)
 if not receipt:raise SystemExit('Missing V36 receipt')
 baseline='/Users/caleul/Documents/Work/Projects/lilka/dist-harness-baselines/20261021-909ab09d-source-reference/original-build-receipt.json'
 excluded=[];used=set();missing=[]
 def valid(p,baselineRole=False):
  r=read(p);b=read(baseline) if baselineRole else receipt
  ok=isinstance(r,dict) and r.get('status')=='quality-passed-performance-inconclusive' and r.get('cleanup',{}).get('status')=='exit-confirmed' and r.get('cleanup',{}).get('remaining')==0 and bool(r.get('runId')) and all(r.get('build',{}).get(k)==b.get(k) and b.get(k) for k in ['sourceFingerprint','appSha256','serverSha256']) and len(r.get('isolation',{}).get('fontAssets',[]))==1 and r['isolation']['fontAssets'][0].get('sha256')==FONT
  if not ok:excluded.append({'path':str(p),'reason':'missing/nonPASS/cleanup/build/font mismatch'})
  return r if ok else None
 def latest(paths):return sorted(set(map(pathlib.Path,paths)),key=lambda p:(p.stat().st_mtime_ns,str(p)),reverse=True)
 result={'receipt':str(receiptPath),'baselineReceipt':baseline,'fontSha256':FONT,'expectedLocals':LOCALS,'expectedMatrix':MATRIX,'locals':[],'matrix':[],'startup':[],'soaks':[],'r02':{'samples':[]}}
 for lane,pattern,names in [('locals','local-matrix-v36-*.json',LOCALS),('matrix','campaign-matrix-v36-*.json',MATRIX)]:
  choices={}
  for manifest in sorted(W.glob(pattern)):
   data=read(manifest) or {}
   for item in data.get('campaigns',[]):
    name=item.get('name');art=item.get('artifacts')
    if name not in names or not art:continue
    report=pathlib.Path(art)/'packaged-report.json';r=valid(report)
    if item.get('exitCode')==0 and r:choices.setdefault(name,[]).append((report,manifest,r['runId']))
  for name in names:
   selected=None
   for report in latest([x[0] for x in choices.get(name,[])]):
    source=next(x for x in choices[name] if x[0]==report)
    if source[2] not in used:selected=source;break
   if selected:used.add(selected[2]);result[lane].append({'name':name,'report':str(selected[0]),'controller':str(selected[1])})
   else:missing.append(f'{lane}:{name}')
 # Startup wrappers archive actual reports under each result directory before deleting private roots.
 for mode in ['relocation','live-materialization','bootstrap-interruption']:
  selected=None
  for p in latest((W/'startup-live-relocation/results').glob(f'{mode}-*/result.json')):
   d=read(p) or {}
   if d.get('status')!='passed' or d.get('sourceFingerprint')!=receipt.get('sourceFingerprint'):continue
   reports=sorted(p.parent.glob('run-*-artifacts/packaged-report.json'))
   if reports and all(valid(q) for q in reports):selected={'name':mode,'result':str(p),'reports':[str(q) for q in reports]};break
  if selected:result['startup'].append(selected)
  else:missing.append(f'startup:{mode}')
 # Read completed CLI logs/controllers: logs are actual JSON reports, not PASS labels.
 reports={}
 for p in W.glob('*v36*.log'):
  d=read(p)
  if isinstance(d,dict) and d.get('runId') and d.get('artifacts'):
   actual=pathlib.Path(d['artifacts'])/'packaged-report.json'
   if actual.exists():reports[str(actual)]=actual
 # CI path can be recorded by a pipeline step log JSON or copied final artifact.
 ci=[]
 for log in W.glob('*v36*ci*.log'):
  if log.stat().st_size>16*1024*1024:continue
  for matched in re.findall(r'^Desktop CI report: (/[^\n]+/desktop-ci-results[.]json)$',log.read_text(errors='replace'),re.M):
   d=read(matched)
   if isinstance(d,dict) and d.get('status')=='passed' and d.get('inputAttestation',{}).get('before',{}).get('sourceFingerprint')==receipt.get('sourceFingerprint'):ci.append(pathlib.Path(matched))
 for p in list(W.glob('*v36*.json'))+list(W.glob('*v36*ci*.log')):
  d=read(p)
  if isinstance(d,dict) and d.get('status')=='passed' and d.get('inputAttestation',{}).get('before',{}).get('sourceFingerprint')==receipt.get('sourceFingerprint'):ci.append(p)
 result['ci']=str(latest(ci)[0]) if ci else '';missing.extend([] if ci else ['ci'])
 for p in latest(reports.values()):
  r=valid(p)
  if not r:continue
  quality=r.get('quality',{})
  if quality.get('originalUpgrade',{}).get('status')=='passed' and 'upgrade' not in result:result['upgrade']={'report':str(p)}
  manifest=p.parent/'soak-manifest.json';fixtures=p.parent/'soak-fixture-events.json';m=read(manifest)
  if isinstance(m,dict) and m.get('status')=='passed' and m.get('durationMinutes') in [10,30,60] and fixtures.exists() and not any(x['minutes']==m['durationMinutes'] for x in result['soaks']):result['soaks'].append({'minutes':m['durationMinutes'],'report':str(p),'manifest':str(manifest),'fixtureRecords':str(fixtures)})
 if 'upgrade' not in result:result['upgrade']={};missing.append('upgrade')
 for minutes in [10,30,60]:
  if not any(x['minutes']==minutes for x in result['soaks']):missing.append(f'soak:{minutes}')
 # Comparison schema uses label + artifacts, not precomputed aggregate metrics.
 for p in latest((W/'repeated-r02-v36-final').glob('*.json')):
  d=read(p)
  if not isinstance(d,dict) or d.get('pairs')!=10 or len(d.get('samples',[]))!=20:continue
  samples=[]
  for sample in d['samples']:
   role=sample.get('label');art=sample.get('artifacts');report=pathlib.Path(art)/'packaged-report.json' if art else pathlib.Path('/nonexistent')
   if role not in ['baseline','candidate'] or not valid(report,role=='baseline'):break
   samples.append({'pair':sample.get('pair'),'role':role,'report':str(report)})
  if len(samples)==20:result['r02']={'samples':samples,'comparison':str(p)};break
 if not result['r02']['samples']:missing.append('r02:20samples')
 result['_inventoryMetadata']={'status':'inventory-complete-await-independent-audit' if not missing else 'incomplete','missing':missing,'excludedEvidence':excluded,'selection':'latest valid matching-source/app/server/font actual report per required unique campaign; original failures never modified or removed','scope':'path inventory only; no full acceptance inferred'}
 output=pathlib.Path(a.output).resolve()
 if output.exists():raise SystemExit('OUTPUT_EXISTS: choose new inventory filename')
 output.write_text(json.dumps(result,indent=2)+'\n');print(json.dumps({'output':str(output),'missing':missing,'locals':len(result['locals']),'matrix':len(result['matrix'])}))
if __name__=='__main__':main()
