"""Read archived bytes only. Does not launch applications, alter evidence or remeasure performance."""
import argparse,pathlib,json,hashlib
p=argparse.ArgumentParser();p.add_argument('--archive',required=True);p.add_argument('--output',required=True);args=p.parse_args();folder=pathlib.Path(args.archive).resolve();out=pathlib.Path(args.output);assert not out.exists(),'OUTPUT_EXISTS';checks=0;errors=[]
def check(ok,label):
 global checks
 checks+=1
 if not ok:errors.append(label)
def load(p):return json.loads(p.read_text())
a=load(folder/'archive.json');proof=load(folder/'candidate-v38-build-receipt.json')
for row in a['files']:
 file=(folder/row['file']).resolve();check(file.is_relative_to(folder) and file.is_file(),'file:'+row['file'])
 if file.is_file():
  with file.open('rb') as f:sha=hashlib.file_digest(f,'sha256').hexdigest()
  check(sha==row['sha256'] and file.stat().st_size==row['bytes'],'sha:'+row['file'])
latest={}
for row in a['campaigns']:latest[row['name']]=row
check(len(latest)==35,'35-current-campaigns')
for name,row in latest.items():
 root=folder/'campaigns'/name/pathlib.Path(row['artifacts']).parent.name
 r=load(root/'packaged-report.json');manifestBytes=(root/'loopback-endpoints.json').read_bytes();m=json.loads(manifestBytes);iso=r['isolation'];policy=(root/'isolation-strict-loopback.sb').read_text()
 check(r['status']=='quality-passed-performance-inconclusive' and row['exitCode']==0,'status:'+name)
 check(all(r['build'][k]==proof[k] for k in ['sourceFingerprint','appSha256','serverSha256']),'build:'+name)
 check(r['runId']==m['runId'] and len(m['ports'])==121 and len({x['port'] for x in m['ports']})==121,'manifest:'+name)
 check(iso['loopbackAllowlist']['enforced'] and hashlib.sha256(manifestBytes).hexdigest()==iso['loopbackAllowlist']['manifestSha256'],'manifest-sha:'+name)
 check('localhost:*' not in policy and all('localhost:'+str(x['port'])+'"' in policy for x in m['ports']),'policy:'+name)
 check(iso['loopback'] and iso['loopbackIPv6'] and iso['externalDenied'] and len(iso['arbitraryLoopbackDenied'])==2 and all(x['denied'] for x in iso['arbitraryLoopbackDenied']),'isolation:'+name)
 check(r['cleanup']['remaining']==0 and r['cleanup']['status']=='exit-confirmed' and r['cleanup']['loopbackReservations']['status']=='reservations-closed','cleanup:'+name)
ci=load(folder/'ci/desktop-ci-results.json');check(ci['status']=='passed' and ci['executedFiles']==209 and ci['expectedFiles']==209,'ci-files')
check(all(x['status']=='passed' and x['failed']==0 for x in ci['results']),'ci-tests')
check(ci['inputAttestation']['status']=='unchanged' and ci['inputAttestation']['before']['sha256']==ci['inputAttestation']['after']['sha256'] and ci['inputAttestation']['after']['sourceFingerprint']==proof['sourceFingerprint'],'ci-inputs')
r={'status':'passed' if not errors else 'failed','checks':checks,'errors':errors,'rawFiles':len(a['files']),'currentCampaigns':len(latest),'scope':'Archive integrity and declared local proof only. Not execution or native/statistical acceptance.'};out.write_text(json.dumps(r,indent=2)+'\n');print(json.dumps(r));raise SystemExit(bool(errors))
