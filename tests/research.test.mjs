import test from 'node:test';
import assert from 'node:assert/strict';
import r from '../src/shared/research.js';
import sampler from '../src/shared/sampling.js';
import hybrid from '../src/shared/hybrid.js';

test('accelerated MiniLM dot products match scalar JS in input order',()=>{
  const bytes=Buffer.from(Array.from({length:384*4},(_,i)=>(i*i+17*i+Math.floor(i/79))%256));
  const record={vectors:bytes.toString('base64'),queries:['a','b','c','d']};
  const {queries}=hybrid.decodePpcIndex(record,[],'de');
  for(const a of queries)for(const b of queries){
    const scalar=a.reduce((sum,x,i)=>sum+x*b[i],0);
    assert.equal(a.buffer.ppcDot(a.byteOffset,b.byteOffset),scalar);
  }
  assert.deepEqual(structuredClone(queries),queries);
});

const item=(x,i)=>({x,doc:i,docCap:1,stratum:'all',quality:i+1});
const items=[[3,0],[-3,0],[0,2],[0,-2],[0,.1],[0,-.1],[0,0]].map(item);
const ids=out=>out.picks.map(p=>p.i);

test('Algorithm 2 returns ordered Y, Z and W with deterministic signs and no repeats',()=>{
  const a=r.ordered(items,6);
  assert.deepEqual(ids(a),[0,2,1,3,6,4]);
  assert.deepEqual(ids(r.ordered(items.map(o=>({...o,x:[o.x[0]+19,o.x[1]]})),5)),[0,2,1,3,6]);
  assert.equal(a.picks[5].score,.1);
  assert.throws(()=>r.ordered(items,5,1),/at least/);
  const tied=items.map(o=>({...o,x:[0,0]}));
  assert.equal(new Set(ids(r.ordered(tied,6))).size,6);
});
test('off-axis penalty can beat a larger raw projection',()=>{
  const v=[[5,3],[5,-3],[-5,3],[-5,-3],[4,0],[-4,0],[0,1],[0,-1]].map(item);
  assert.deepEqual(ids(r.ordered(v,4,2)),[4,6,5,7]);
});
test('Vendi spectrum handles copies, orthogonal samples, unequal multiplicity and strict threshold',()=>{
  const a=[1,0],b=[0,1];
  assert.equal(r.decision([a,a],2).reranked,true);
  assert.equal(r.decision([a,b],3).reranked,false);
  assert.equal(r.decision([a],1).reranked,false);
  assert(Math.abs(r.vendi([a,a,b])-Math.exp(-2/3*Math.log(2/3)-1/3*Math.log(1/3)))<1e-10);
  assert.throws(()=>r.decision([a,b],0));
});
const pool=Array.from({length:24},(_,i)=>({id:'id'+i,doc:'doc'+i,row:i,language:'en',speaker:'speaker'+i%12,date:i%2?'1980':'2010',text:'workers of region '+i}));
const index={meta:{language:'en'},queries:[[1,0]],vectors:new Map(pool.map((row,i)=>['en-'+i+'-'+row.id,i%3===0?[0,1]:[1,0]]))};
const opts={language:'en',from:1900,to:2025,limit:6,controls:2,seed:17,terms:{indirect:'workers'},strata:'decade',perSpeaker:1};
const draw=(method,extra={})=>sampler.samplePpc(pool,{...opts,method,...extra},index);
test('shared comparison cache preserves method audits and invalidates across edits',()=>{
  const cache={};
  for(const change of [{},{seed:72},{terms:{indirect:'region'}},{from:1995,limit:3},{perSpeaker:0}]){
    for(const method of ['hybrid','random','baseline','coverage','dpp','adaptive','hybrid']){
      const config={...opts,method,diversity:0,...change};
      assert.deepEqual(sampler.samplePpc(pool,config,index,{cache}),sampler.samplePpc(pool,config,index));
    }
  }
});
test('adaptive selection preserves the exact hybrid or MMR draw on the two sides of the gate',()=>{
  const a=draw('adaptive',{vendiThreshold:1});
  assert.deepEqual(a.rows,draw('hybrid',{diversity:0}).rows);
  const b=draw('adaptive',{vendiThreshold:6});
  assert.equal(b.semanticIndex.reranked,true);
  assert.deepEqual(b.rows,draw('hybrid').rows);
  assert.equal(b.semanticIndex.initialIds.length,6);
});
for(const method of ['ordered','adaptive','qmac']){
  test(method+' shares controls, respects caps and stratification, audits and rejects impossible budgets',()=>{
    const options={qmac:{steps:3},excluded:['en-9-id9']};
    const varied={...index,vectors:new Map([...index.vectors.keys()].map((key,i)=>[key,[Math.cos(i),Math.sin(i)]]))};
    const run=()=>sampler.samplePpc(pool,{...opts,...options,method},varied);
    const a=run();
    assert.deepEqual(a,run());
    assert.equal(a.semanticIndex.objective,method);
    assert.deepEqual(a.rows.slice(0,2),draw('random').rows.slice(0,2));
    assert.equal(new Set(a.rows.map(x=>x.id)).size,8);
    assert.equal(new Set(a.rows.map(x=>x.speaker)).size,8);
    assert.equal(a.rows.slice(2).filter(x=>x.date==='2010').length,3);
    assert.throws(()=>draw(method,{limit:30}),/eligible/);
    assert.throws(()=>sampler.samplePpc(pool,{...opts,method}),/index/);
  });
}
test('QMAC Table 2, full feature count, random baselines, same seed and best checkpoint',()=>{
  assert.equal(Object.keys(r.presets).length,6);
  assert.deepEqual(r.presets['SmallThoughts-30'],[3.7824e-3,24.4853,2.3954e-7]);
  const run=(steps,batch)=>r.qmac(items,3,{seed:7,steps,batch});
  const a=run(1024,128);
  assert.equal(a.audit.baselines,128);
  assert.equal(a.audit.frequencies,1024);
  assert.equal(a.audit.baseline.length,5);
  assert.equal(a.audit.steps,Math.min(1024,a.audit.bestStep+128));
  assert.deepEqual(ids(a),ids(run(a.audit.bestStep,256)));
  assert(a.audit.bestStep>1);
  assert.equal(new Set(ids(a)).size,3);
  assert.throws(()=>r.qmac(items,3,{seed:7,preset:'unknown'}));
  assert.throws(()=>r.qmac(items.map(v=>({...v,quality:0})),3,{seed:7}));
  assert.equal(r.qmac(items,items.length,{seed:7}).picks.length,items.length);
});
