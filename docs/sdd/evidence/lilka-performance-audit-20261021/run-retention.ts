import { ConversationGenerationRunService } from '/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/domain/services/conversation-generation-run.service';
const logger = { info(){},debug(){},warn(){},error(){} };
const service:any = new ConversationGenerationRunService({} as any,{} as any,{} as any,{} as any,logger as any);
const snapshot=()=>{Bun.gc(true); const m=process.memoryUsage();return {heapMiB:m.heapUsed/1048576,rssMiB:m.rss/1048576};};
const initial=snapshot();
const cases=[];
for (const count of [1000,10000,50000]) {
 const run:any=service.createGenerativeRun({agentId:'fixture-agent',conversationId:`fixture-${count}`});run.status='running';
 const start=performance.now();
 for(let i=0;i<count;i++)service.publishChunk(run,{type:'text-delta',text:`${i}:`+'x'.repeat(128)});
 const appendMs=performance.now()-start;
 const after=snapshot();
 run.status='completed';run.completedAt=new Date().toISOString();
 let n=0;const replayStart=performance.now();for await(const e of service.subscribe(run.runId)){n++;}
 cases.push({count,appendMs,replayMs:performance.now()-replayStart,replayed:n,retainedEvents:run.events.length,...after});
 service.runs.clear();service.activeByConversationId.clear();
}
const streams=[];const start=performance.now();
for(let r=0;r<8;r++){
 const run:any=service.createGenerativeRun({agentId:'fixture-agent',conversationId:`parallel-${r}`});run.status='running';
 for(let i=0;i<10000;i++)service.publishChunk(run,{type:'text-delta',text:`${r}:${i}:`+'x'.repeat(128)});
 streams.push(run);
}
const parallel={runs:8,eventsPerRun:10000,eventsRetained:streams.reduce((s,r)=>s+r.events.length,0),appendMs:performance.now()-start,...snapshot()};
service.runs.clear();service.activeByConversationId.clear();streams.length=0;
for(let i=0;i<250;i++){const r:any=service.createGenerativeRun({agentId:'fixture-agent',conversationId:`done-${i}`});r.status='completed';r.completedAt=new Date().toISOString();}
const beforePrune=service.runs.size;service.pruneCompletedRuns();const afterPrune=service.runs.size;
service.runs.clear();service.activeByConversationId.clear();service.onModuleDestroy();
console.log(JSON.stringify({environment:{runtime:Bun.version,platform:process.platform,arch:process.arch},initial,cases,parallel,completedCap:{beforePrune,afterPrune},final:snapshot(),limits:'Synthetic chunks through actual publish/replay implementation, no HTTP, SQLite, model, external ACP or Electron; timings run on shared host.'},null,2));
