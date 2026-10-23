const mode=process.argv[2];const{once}=await import('node:events');
const chunk=mode==='unterminated'?'x'.repeat(65536):'x'.repeat(63)+'\n';
for(let n=0;n<(mode==='unterminated'?256:262144);n++){if(!process.stdout.write(chunk))await once(process.stdout,'drain');}
process.stderr.write('PRODUCED\n');setTimeout(()=>{if(mode==='unterminated')process.stdout.write('\n');process.stdout.end();},2000);
