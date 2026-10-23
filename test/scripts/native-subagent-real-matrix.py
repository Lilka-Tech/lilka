"""Run four fresh authorized real cases serially; inspect background receipts, never replay a tool."""
import json,pathlib,time,urllib.request,subprocess,os,sys,importlib.util
p=pathlib.Path(sys.argv[1]);m=json.loads((p/'manifest.json').read_text());base=m['controlUrl']
spec=importlib.util.spec_from_file_location('native_verify',pathlib.Path(__file__).with_name('native-subagent-real-verify.py'));verifier=importlib.util.module_from_spec(spec);spec.loader.exec_module(verifier)
def status():return json.load(urllib.request.urlopen(base+'/__validation/status'))
def post(path,obj):return json.load(urllib.request.urlopen(urllib.request.Request(base+path,data=json.dumps(obj).encode(),headers={'Content-Type':'application/json'})))
def wait_terminal():
 deadline=time.monotonic()+900
 while True:
  s=status();processing=any((u.get('providerMetadata')or{}).get('subagentDelivery',{}).get('executionStatus')=='processing'for u in s['messages'])
  if not processing and all(r['status']in ['completed','failed','cancelled']for r in s['runs']):return s
  if time.monotonic()>deadline:raise RuntimeError('Read-only wait expired; no resend')
  time.sleep(5)
s=status()
if s['started']or s['runs']or any(c.get('parentConversationId')for c in s['conversations']):raise RuntimeError('Fresh zero-child baseline required')
(p/'baseline.json').write_text(json.dumps(s,indent=2));print('baseline',len(s['conversations']),0,flush=True)
for provider in ['cursor','kiro']:
 w=post('/__validation/warm',{'provider':provider,'scenario':'single'});(p/(provider+'-session-router.json')).write_text(json.dumps(w,indent=2));print('warm',provider,w['status'],w['error'],flush=True)
 if not w['ok']or w['status']!='ready':raise RuntimeError('Real warm session not ready')
m['warmSessionStatus']=[dict(provider=n,**{k:w.get(k)for k in ['status','ok','error','warmSessionId']})for n in ['cursor','kiro']for w in [json.loads((p/(n+'-session-router.json')).read_text())]];(p/'manifest.json').write_text(json.dumps(m,indent=2))
for provider,scenario in [('cursor','single'),('kiro','single'),('cursor','team'),('kiro','team')]:
 r=post('/__validation/start',{'provider':provider,'scenario':scenario});print('started',provider,scenario,r,flush=True);s=wait_terminal();root=m['providers'][provider]['roots'][scenario];children=[c for c in s['conversations']if c.get('parentConversationId')==root];calls=[verifier.tool_name(part)for msg in s['messages']if msg['conversationId']==root and not msg.get('contextExcluded')for part in msg.get('streamParts')or[]if part.get('type')=='tool-call'];completed_initial=any(msg['role']=='user'and msg['conversationId']==children[0]['id']and(msg.get('providerMetadata')or{}).get('subagentDelivery',{}).get('executionStatus')=='completed'for msg in s['messages'])if len(children)==1 else False
 if calls.count('message_subagent')==0 and completed_initial:
  env=os.environ.copy();env['LILKA_NATIVE_TEST_OUTPUT_DIR']=str(p);continuation=subprocess.run(['bun','test/scripts/native-subagent-continue-scoped.ts',provider,scenario],env=env,capture_output=True,text=True);print('pending-followup-continuation',continuation.returncode,continuation.stdout,continuation.stderr,flush=True)
  if continuation.returncode:raise RuntimeError('Continuation validation failed; no resend')
  s=wait_terminal()
 print('terminal',provider,scenario,'errors',len(s['providerErrors']),'receipts',sum(t['event']=='accept'for t in s['deliveryTimeline']),flush=True)
print('DONE',flush=True)
