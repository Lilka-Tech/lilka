import importlib.util,json,pathlib,hashlib
W=pathlib.Path('/tmp/lilka-performance-implementation-20261021');module=W/'analyze-soak-r02-v36-foreground.py';spec=importlib.util.spec_from_file_location('foreground',module);a=importlib.util.module_from_spec(spec);spec.loader.exec_module(a)
m=json.loads((W/'audit-inventory-v36-final-r2.json').read_text())
for x in m['soaks']:
 paths=[x['manifest'],x['report'],x['fixtureRecords']];values=[json.loads(pathlib.Path(p).read_text()) for p in paths];result=a.analyze(values[0],values[1],values[2],observation_scope=a.FOREGROUND_SCOPE)
 assert result['status']=='recorded-soak-and-oracles-consistent';result['inputs']=[{'path':p,'sha256':hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest(),'bytes':pathlib.Path(p).stat().st_size} for p in paths];result['analyzer']={'path':str(module),'sha256':hashlib.sha256(module.read_bytes()).hexdigest()}
 prefix=W/f"soak-v36-{x['minutes']}m-phase-aware-final";prefix.with_suffix('.json').open('x').write(json.dumps(result,indent=2,ensure_ascii=False)+'\n')
 warnings=result['foregroundOwnerWarnings'];owners=max(w['rawTransport']['owners'] for w in warnings);active=max(w['rawTransport']['activeResultOwners'] for w in warnings);connections=max(w['rawTransport']['connections'] for w in warnings)
 note=f"\n## Foreground: transporte não quieto\n\nScope explícito `{a.FOREGROUND_SCOPE}`. {len(warnings)} snapshots coletados antes do teardown de rota; quietObserved=false. Máximos brutos: owners={owners}, activeResultOwners={active}, connections={connections}. Nenhum byte foi subtraído. A identidade dos owners adicionais não está atribuída por esses contadores. O contrato de limites, filas vazias, storage, estágios de payload sem trabalho e cleanup final foi verificado; isso não comprova ausência de leak nem aceite nativo/produção. Consulte foregroundOwnerWarnings no JSON para todos os valores brutos.\n"
 prefix.with_suffix('.md').open('x').write(a.markdown(result)+note)
 print(prefix)
