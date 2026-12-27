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
    const single=stageSummary(receipt({attempted:1,errors:1,review:1}));
    expect(single.degraded).toBe(false);
    expect(single.markdown).toContain('| Description extraction | 1 | 0 | 1 | 1 | All attempts held for review |');
    expect(stageSummary(receipt({attempted:2,errors:2,review:2})).degraded).toBe(false);
    const unfinished=stageSummary(receipt({attempted:2,errors:1,review:1}));
    expect(unfinished.markdown).toContain('| Description extraction | 2 | 0 | 1 | 1 | No successful attempts |');
    expect(unfinished.degraded).toBe(false);
    expect(stageSummary(receipt({attempted:2,completed:2})).degraded).toBe(false);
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
  it('reports optional upkeep with bounded numerics, including on paid-disabled schedules',()=>{
    const normal=JSON.parse(receipt({},true).split('\n').at(-1)!);
    const input=(attempted:number,completed=attempted)=>JSON.stringify({...normal,stages:{...normal.stages,
      maintenance:{attempted,completed,errors:0,review:0,detail:'PRIVATE'}}});
    expect(stageSummary(input(150)).markdown).toContain('Additional recording checks | 150 | 150');
    expect(stageSummary(input(8)).markdown).not.toContain('PRIVATE');
    expect(()=>stageSummary(input(151))).toThrow(/stage report/);
    expect(()=>stageSummary(input(8,5))).toThrow(/stage report/);
  });
  it('counts catalog lookups independently from disabled individual review stages',()=>{
    const normal=JSON.parse(receipt({},true).split('\n').at(-1)!);
    const report=(attempted:number,completed=attempted)=>JSON.stringify({...normal,stages:{...normal.stages,
      bibliography:{attempted,completed,errors:0,review:0,body:'PRIVATE'}}});
    const summary=stageSummary(report(3));
    expect(summary.markdown).toContain('Edition lookups | 3 | 3');
    expect(summary.markdown).toContain('Review samples | 0 | 0 | 0 | 0 | Disabled');
    expect(summary.markdown).not.toContain('PRIVATE');
    expect(()=>stageSummary(report(4))).toThrow(/stage report/);
    expect(()=>stageSummary(report(1,0))).toThrow(/stage report/);
    normal.stages.readerAcquire.attempted=1;
    expect(()=>stageSummary(report(0))).toThrow(/stage report/);
    expect(stageSummary(JSON.stringify(normal)).markdown).toContain('Review samples | 1');
  });
  it('escalates a complete batch of review holds but tolerates a single ambiguous record',()=>{
    expect(stageSummary(receipt({attempted:1,completed:0,errors:1,review:1})).degraded).toBe(false);
    const summary=stageSummary(receipt({attempted:10,completed:0,errors:10,review:10}));
    expect(summary.degraded).toBe(true);
    expect(summary.warnings).toContain('Description extraction — All attempts held for review');
  });
  it('prints only a fixed stage message on a failed checkout, checkpoint or export',()=>{
    expect(failureNotice('PRIVATE\n{"ok":false,"phase":"export","text":"PRIVATE"}')).toMatch(/Export/);
    for(const input of ['PRIVATE','{"ok":false,"phase":"PRIVATE"}','{"ok":true,"phase":"PRIVATE"}'])
      expect(failureNotice(input)).not.toContain('PRIVATE');
  });
});

describe('checkpoint diagnostics', () => {
  it('reports per-run provider deferral separately from durable holds, using only known labels', () => {
    const result = JSON.parse(receipt({ attempted: 2, errors: 2, review: 2 }).split('\n').at(-1)!);
    result.stages.cover.attempted = 2;
    const summary = (deferredProviders: unknown, noEnrich = false) => stageSummary(JSON.stringify({
      ...result, noEnrich, pendingPurchases: 2, deferredProviders, error: 'PRIVATE'
    }));
    const notice = (deferredProviders: unknown) => failureNotice(JSON.stringify({
      ok: false, phase: 'export', pendingPurchases: 2, deferredProviders, detail: 'PRIVATE'
    }));
    for (const [value, label] of [['openai','OpenAI'],['jev','Jev'],['both','OpenAI and Jev']]) {
      const out = summary(value);
      expect(out.warnings).toHaveLength(2);
      expect(out.markdown).toContain('| Cover checks | 2 | 0 | 0 | 0 | Deferred |');
      expect(out.markdown).toContain('| Description extraction | 2 | 0 | 2 | 2 | All attempts held for review |');
      expect(out.degraded).toBe(true);
      for (const text of [out.markdown, notice(value)]) {
        expect(text).toContain(label + ' calls paused for this run');
        expect(text).toContain('2 paid requests pending private reconciliation');
        expect(text).not.toContain('PRIVATE');
      }
    }
    for (const value of [null, 1, true, 'other', 'openai\n::error::PRIVATE', {}, ['openai']]) {
      expect(() => summary(value)).toThrow(/stage report/);
      expect(notice(value)).toBe(notice(undefined));
    }
    const free = JSON.parse(receipt({}, true).split('\n').at(-1)!);
    expect(() => stageSummary(JSON.stringify({ ...free, deferredProviders: 'both' }))).toThrow(/stage report/);
  });
  it('alerts on a new pause split across otherwise productive stages even with historical holds', () => {
    const run = JSON.parse(receipt({attempted:3,completed:2,errors:1,review:1}).split('\n').at(-1)!);
    run.stages.cover = { attempted: 2, completed: 1, errors: 1, review: 1 };
    run.pendingPurchases = 22;
    expect(stageSummary(JSON.stringify(run)).degraded).toBe(false);
    const summary = stageSummary(JSON.stringify({ ...run, deferredProviders: 'openai' }));
    expect(summary.degraded).toBe(true);
    expect(summary.markdown).toContain('| Cover checks | 2 | 1 | 1 | 1 | Partial |');
    expect(summary.warnings).toContainEqual(expect.stringContaining('OpenAI calls paused'));
  });
  it('reports only bounded purchase counts on saved failures, free days and otherwise healthy runs', () => {
    const normal = JSON.parse(receipt().split('\n').at(-1)!);
    const summary = (pendingPurchases: unknown, noEnrich = false) => stageSummary(JSON.stringify({
      ...normal, noEnrich, pendingPurchases, detail: 'PRIVATE'
    }));
    for (const free of [true, false]) {
      const result = summary(1, free);
      expect(result.warnings).toEqual(['Automatic retries blocked for 1 paid request pending private reconciliation.']);
      expect(result.markdown).toContain(result.warnings[0]);
      expect(result.markdown).not.toContain('PRIVATE');
      expect(result.degraded).toBe(false);
    }
    expect(summary(100).markdown).toContain('100+ paid requests');
    const notice = (pendingPurchases: unknown, phase = 'work') => failureNotice('PRIVATE\n' +
      JSON.stringify({ ok: false, phase, pendingPurchases, detail: 'PRIVATE' }));
    expect(notice(2)).toContain('checkpointed. Automatic retries blocked for 2 paid requests');
    expect(notice(2, 'restore')).not.toContain('reconciliation');
    for (const value of ['1\n::error::PRIVATE', -1, 0, 0.5, 101, [1], {}, null]) {
      expect(() => summary(value)).toThrow(/stage report/);
      expect(notice(value)).toBe(notice(undefined));
    }
    const held = { ...normal, noEnrich: true, paidHold: 'unconfirmed', pendingPurchases: 1 };
    expect(stageSummary(JSON.stringify(held)).warnings).toHaveLength(2);
    expect(() => stageSummary(JSON.stringify({ ...normal, noEnrich: true, replay: true, pendingPurchases: 1 }), true)).toThrow(/stage report/);
  });
  const notice = (step: unknown, earlier?: unknown) =>
    failureNotice('private child log\n' + JSON.stringify({ ok: false, phase: 'checkpoint', step, earlier, detail: 'PRIVATE BODY' }));
  it.each([
    ['database', 'restored database'], ['history', 'source history'], ['backup', 'SQLite backup'],
    ['verify', 'snapshot verification'], ['credentials', 'credential check'], ['pack', 'archive creation'],
    ['roundtrip', 'archive restore'], ['privacy', 'repository visibility'], ['upload', 'asset upload'],
    ['draft', 'draft verification'], ['base', 'previous checkpoint'], ['promote', 'release promotion'],
    ['published', 'published release verification']
  ])('names the fixed checkpoint step %s without private details', (step, label) => {
    expect(notice(step)).toContain(label);
    expect(notice(step)).not.toContain('PRIVATE');
    expect(notice(step)).toContain('paid work');
  });
  it('preserves a preceding processing or export failure, only from the fixed list', () => {
    expect(notice('upload', 'export')).toContain('Export also failed');
    expect(notice('draft', 'work')).toContain('Processing also failed');
    const generic = notice(undefined);
    for (const value of ['PRIVATE', ['upload'], null, {}, 'constructor', 'upload\n::error::PRIVATE']) {
      expect(notice(value, value)).toBe(generic);
      expect(notice('draft', value)).toBe(notice('draft'));
    }
  });
  it('reports holds separately from deliberate no-enrichment runs and rejects inconsistent receipts', () => {
    const data = JSON.parse(receipt({}, true).split('\n').at(-1)!);
    const held = (paidHold: unknown, noEnrich = true) => stageSummary(JSON.stringify({ ...data, noEnrich, paidHold }));
    for (const reason of ['unconfirmed', 'unavailable']) {
      const result = held(reason);
      expect(result.markdown).toContain('Paid enrichment held');
      expect(result.warnings).toHaveLength(1);
      expect(() => held(reason, false)).toThrow(/stage report/);
    }
    expect(() => held('PRIVATE')).toThrow(/stage report/);
    expect(stageSummary(receipt({}, true)).warnings).toEqual([]);
  });
});

it('treats an unconfirmed paid attempt as a visible hold on free processing only', () => {
  const normal = JSON.parse(receipt({}, true).split('\n').at(-1)!);
  const held = { ...normal, paidHold: 'unconfirmed' };
  expect(() => stageSummary(JSON.stringify({ ...held, replay: true }), true)).toThrow(/stage report/);
  held.stages.cover.attempted = 1;
  expect(() => stageSummary(JSON.stringify(held))).toThrow(/stage report/);
});
