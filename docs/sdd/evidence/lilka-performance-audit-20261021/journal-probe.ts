import { JournalPartBuffer } from '/Users/caleul/Documents/Work/Projects/lilka/src/server/lilka/execution-traces/application/services/journal-part-buffer';
const results=[];
for(const n of [1000,5000,10000]){
 let batches=0;const journal={appendPartBatch:async()=>{batches++;}};
 const buffer=new JournalPartBuffer(journal as any,'fixture-exec','fixture-call');
 const start=performance.now();for(let i=0;i<n;i++)buffer.append({type:'text-delta',text:'abcdefghijklmnop'});
 const appendMs=performance.now()-start;await buffer.flush();
 results.push({probe:'actual JournalPartBuffer text append',events:n,textCharacters:n*16,appendMs,batches});
}
let release!:()=>void;const gate=new Promise<void>(r=>release=r);let started=0,completed=0;
const journal={appendPartBatch:async()=>{started++;await gate;completed++;}};
const buffer=new JournalPartBuffer(journal as any,'fixture-exec','fixture-call');
Bun.gc(true);const before=process.memoryUsage().heapUsed;
for(let i=0;i<2000;i++)buffer.append({type:'tool-result',toolCallId:`tool-${i}`,result:'x'.repeat(4096)} as any);
await Promise.resolve();await Promise.resolve();Bun.gc(true);
results.push({probe:'slow journal blocked; actual queue',eventsSubmitted:2000,batchesStarted:started,batchesCompleted:completed,heapDeltaMiB:(process.memoryUsage().heapUsed-before)/1048576,queuedPayloadLowerBoundMiB:2000*4096/1048576});
release();await buffer.flush();results.push({probe:'drain cleanup',completed});
console.log(JSON.stringify(results,null,2));
