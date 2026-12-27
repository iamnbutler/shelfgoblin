import { describe,expect,it } from 'vitest';
import { failureNotice,stageSummary } from './catalog-result.mjs';

function receipt(changes: Record<string,unknown>={}, noEnrich=false) {
  const item={attempted:0,completed:0,errors:0,review:0};
  const stages=Object.fromEntries(['discovery','sources','audio','extract','assess','cover','readerAcquire','readerEnrich']
    .map(stage=>[stage,{...item,...(stage==='extract'?changes:{})}]));
  return 'PRIVATE RUNNER OUTPUT\n'+JSON.stringify({ok:true,privateCheckpoint:true,noEnrich,publicCommit:true,stages});
}
describe('safe processing summaries',()=>{
  it('reports an authentication outage even after a successful checkpoint',()=>{
    const output=stageSummary(receipt({attempted:1,errors:1,stopped:'authentication',body:'PRIVATE BODY'}));
    expect(output.degraded).toBe(true);
    expect(output.warnings).toContain('Description extraction — Authentication failed');
    expect(JSON.stringify(output)).not.toContain('PRIVATE');
  });
  it('distinguishes intentional free operation and a single held review from an outage',()=>{
    expect(stageSummary(receipt({},true)).degraded).toBe(false);
    expect(stageSummary(receipt({attempted:1,errors:1,review:1})).degraded).toBe(false);
    expect(stageSummary(receipt({attempted:1,errors:1})).degraded).toBe(true);
    expect(stageSummary(receipt({stopped:'configuration'})).degraded).toBe(true);
    expect(stageSummary(receipt({stopped:'rate-limit'})).degraded).toBe(true);
  });
  it.each([{attempted:11},{attempted:-1},{completed:1},{review:1},{stopped:'PRIVATE TEXT'},{errors:'1'}])('rejects an invalid stage %j',fields=>{
    expect(()=>stageSummary(receipt(fields))).toThrow(/stage report/);
  });
  it('refuses unexpected paid jobs on a free pass',()=>{
    expect(()=>stageSummary(receipt({attempted:1},true))).toThrow(/stage report/);
  });
  it('requires explicit replay, no work and a disabled paid stage for checkpoint recovery',()=>{
    const result=JSON.parse(receipt({},true).split('\n').at(-1)!);
    const replay=JSON.stringify({...result,replay:true});
    expect(stageSummary(replay,true).markdown).toContain('Republished');
    expect(()=>stageSummary(replay)).toThrow(/stage report/);
    expect(()=>stageSummary(receipt({},true),true)).toThrow(/stage report/);
    expect(()=>stageSummary(JSON.stringify({...result,replay:true,noEnrich:false}),true)).toThrow(/stage report/);
    result.stages.audio.attempted=1;
    expect(()=>stageSummary(JSON.stringify({...result,replay:true}),true)).toThrow(/stage report/);
  });
  it('prints only a fixed stage message on a failed checkout, checkpoint or export',()=>{
    expect(failureNotice('PRIVATE\n{"ok":false,"phase":"export","text":"PRIVATE"}')).toMatch(/Export/);
    for(const input of ['PRIVATE','{"ok":false,"phase":"PRIVATE"}','{"ok":true,"phase":"PRIVATE"}'])
      expect(failureNotice(input)).not.toContain('PRIVATE');
  });
});
