import sys,os,json,datetime
from pathlib import Path
event=sys.argv[1]; scope=sys.argv[2]
root=Path.cwd(); package=json.loads((root/"package.json").read_text())
directory=root/"output/playwright/lilka-qa"; directory.mkdir(parents=True,exist_ok=True)
record={"time":datetime.datetime.now(datetime.timezone.utc).isoformat(),"event":event,"scope":scope,"cwd":str(root),"package":package.get("name"),"has_test":any("test" in key for key in package.get("scripts",{}))}
with (directory/"hook-audit.jsonl").open("a") as output: output.write(json.dumps(record)+"\n")
print("QA Lilka: hook "+event+" executado; workspace "+str(root)+". Use evidências reais e preserve arquivos do produto.")
