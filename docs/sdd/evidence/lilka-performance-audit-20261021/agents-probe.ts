import { SubagentExecutorAdapter } from '/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/outbound/adapters/subagent-executor.adapter.ts';
import { SubagentDialogueCoordinator } from '/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/domain/services/subagent-dialogue-coordinator.service.ts';
import { AcpTeamCoordinatorService } from '/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/messages/domain/services/acp-team-coordinator.service.ts';
const logger:any={info(){},warn(){},debug(){},error(){}};
const coord=new SubagentDialogueCoordinator();
const svc:any=new SubagentExecutorAdapter(logger,{} as any,{} as any,{} as any,coord);
let active=0,peak=0,produced=0,started=0; let release:any; const gate=new Promise<void>(r=>release=r);
svc.startStream=async()=>({fullStream:(async function*(){for(let i=0;i<40;i++)yield {type:'tool-call',toolName:'spawn_subagent',input:{prompt:'x',systemPrompt:'x'}};yield {type:'tool-call',toolName:'submit_result',input:{result:'done'}};})()});
svc.executeSubagentStream=async function*(){active++;started++;peak=Math.max(peak,active);try {for(let i=0;i<100;i++){produced++;yield {type:'subagent-text-delta',text:'x'.repeat(1024)};}await gate;return {text:'done'};}finally{active--;}};
const stream=svc.runLeaderCoordination({model:{provider:{name:'mock'}},systemPrompt:'x',prompt:'x',parentAgent:{id:'mock'},userSettings:{},depth:1,subagentId:'leader',runId:'run'});
await stream.next();await Bun.sleep(30);
console.log(JSON.stringify({probe:'actual inline leader with mocked streams, consumer paused after one event',started,peakActive:peak,producedWorkerEvents:produced,bufferedPayloadLowerBoundBytes:(produced-1)*1024}));
release();let consumed=1;for await(const e of stream)consumed++;console.log(JSON.stringify({probe:'drain and cleanup',consumed,activeAfter:active,pendingQuestions:coord.pendingCount('run' as any)}));
for(const workers of [1,4,16,40]){
 let queries=0,agentHydrations=0;const ids=['leader',...Array.from({length:workers},(_,i)=>'w'+i)];
 const agent=(id:string)=>({id,scopeProjectId:'project',executionSequence:[{type:'model',id:'model'}],resolvedExecutionSequence:[{type:'model',id:'model'}],model:{id:'model',supportsTools:true}});
 const db:any={getRepository(entity:any){return {async findOneByOrFail({id}:any){queries++;if(entity.name==='ConversationEntity')return {projectId:'project',targetId:'caller'};if(entity.name==='ProjectEntity')return {ownerId:'principal'};return agent(id);},async find(){queries++;return ids.map(id=>({kind:'advisor',advisorAgentId:id}));},async findOneBy({id}:any){queries++;return agent(id);},async findOne(){queries++;return {id:'model',provider:{}};}};}};
 const team:any=new AcpTeamCoordinatorService(db,{} as any,{getOrCreateDefault:async()=>{queries++;return {id:'principal'}}} as any,{queryAgentById:async(id:string)=>{agentHydrations++;return agent(id)}} as any,{} as any,{} as any,{} as any);
 const plan={accountUserId:'principal',parentConversationId:'parent',projectId:'project',callerAgentId:'caller',leaderTargetAgentId:'leader',leaderDepth:1,maxDepth:3,workers:ids.slice(1).map(targetAgentId=>({targetAgentId}))};
 for(let i=0;i<workers;i++)await team.validatePlan(plan);
 console.log(JSON.stringify({probe:'one full polling round, actual validatePlan on mocked repositories',workers,queries,agentHydrations,total:queries+agentHydrations}));
}
