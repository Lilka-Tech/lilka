import { expect, it } from 'bun:test';
import { MemoryEngineAcpValidationClient } from '../../../../scripts/lib/memory-engine-acp-client';

// Real stdio process exercises the ACP contract without a provider or account writes.
function client(scenario: 'auto' | 'fixed-default' | 'permission' | 'hang') {
  const script = `
 const mode={id:'mode',category:'mode',currentValue:'agent',options:[{value:'ask',name:'Ask'}]};
 const model={id:'model',category:'model',currentValue:'default',options:[{value:'default',name:${JSON.stringify(scenario === 'fixed-default' ? 'Sonnet' : 'Auto')}}]};
 const reply=(id,result)=>console.log(JSON.stringify({jsonrpc:'2.0',id,result}));
 for await(const line of console){const m=JSON.parse(line);if(!m.method)continue;
 if(m.method==='initialize')reply(m.id,{authMethods:[]});
 if(m.method==='session/new')reply(m.id,{sessionId:'isolated',configOptions:[mode,model]});
 if(m.method==='session/set_config_option'){(m.params.configId==='mode'?mode:model).currentValue=m.params.value;reply(m.id,{configOptions:[mode,model]});}
 if(m.method==='session/prompt'){
 if(${JSON.stringify(scenario)}==='hang')continue;
 if(${JSON.stringify(scenario)}==='permission')console.log(JSON.stringify({jsonrpc:'2.0',id:999,method:'session/request_permission',params:{sessionId:'isolated',options:[]}}));
 console.log(JSON.stringify({jsonrpc:'2.0',method:'session/update',params:{update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'{"results":[]}'}}}}));
 reply(m.id,{stopReason:'end_turn'});
 }}
 `;
  return new MemoryEngineAcpValidationClient({ command: process.execPath, args: ['-e', script] });
}
it('confirms explicit Auto and Ask through ACP stdio', async () => {
  const transport = client('auto');
  try {
    await transport.initialize();
    expect(await transport.generate('Synthetic evidence')).toBe('{"results":[]}');
    expect(transport.selections).toEqual([{ model: 'default', mode: 'ask' }]);
    expect(transport.deniedRequests).toBe(0);
  } finally {
    await transport.close();
  }
});
it('rejects a fixed model labelled default', async () => {
  const transport = client('fixed-default');
  try {
    await transport.initialize();
    await expect(transport.generate('Synthetic evidence')).rejects.toThrow('ACP_AUTO_OR_ASK_UNAVAILABLE');
  } finally {
    await transport.close();
  }
});
it('denies permissions and fails the evaluation rather than approving tool access', async () => {
  const transport = client('permission');
  try {
    await transport.initialize();
    await expect(transport.generate('Synthetic evidence')).rejects.toThrow('ACP_TOOL_REQUEST_DENIED');
    expect(transport.deniedRequests).toBe(1);
  } finally {
    await transport.close();
  }
});
it('cancels a stalled ACP generation on deadline', async () => {
  const transport = client('hang');
  try {
    await transport.initialize();
    await expect(transport.generate('Synthetic evidence', AbortSignal.timeout(50))).rejects.toThrow('ACP_EVALUATION_DEADLINE');
  } finally {
    await transport.close();
  }
});
