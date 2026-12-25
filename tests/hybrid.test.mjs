import test from 'node:test';
import assert from 'node:assert/strict';
import sampler from '../src/shared/sampling.js';
import hybrid from '../src/shared/hybrid.js';
import ranker from '../scripts/rank-ppc.cjs';
const pool=Array.from({length:18},(_,i)=>({id:'r'+i,doc:'doc'+i,row:i,date:'1990',text:(i<4?'workers':'news')+' '+i,language:'en',speaker:'speaker'+i}));
const options={language:'en',terms:{explicit:'workers'},seed:127,from:1900,to:2026,limit:5,controls:1,method:'hybrid',strata:'random'};
const index={meta:{language:'en'},queries:[[0,1],[1,0]],vectors:new Map(pool.map((r,i)=>['en-'+i+'-'+r.id,i===8?[0,1]:[1,0]]))};
test('hybrid compares the same controls with wider candidate coverage',()=>{
  const a=sampler.samplePpc(pool,{...options,method:'baseline'});
  const b=sampler.samplePpc(pool,options,index);
  assert.deepEqual(a.rows[0],b.rows[0]);
  assert.ok(hybrid.compareDraws(a,b).hybrid.withoutCue>0);
  assert.throws(()=>sampler.samplePpc(pool,options));
  assert.deepEqual(b,sampler.samplePpc(pool,options,index));
});
test('random candidates continue the control rotation, respect caps and retire prior IDs',()=>{
  const records=pool.map((row,i)=>({...row,date:String(1950+10*(i%3)),speaker:'speaker'+(i%9)}));
  const opts={...options,method:'random',strata:'decade',perSpeaker:1,controls:2,limit:6};
  const draw=sampler.samplePpc(records,opts);
  const ids=batch=>batch.rows.map(r=>r.id);
  assert.deepEqual(ids(draw),ids(sampler.samplePpc(records,{...opts,controls:8,limit:0})));
  assert.equal(draw.rows.filter(r=>r.group==='random').length,6);
  assert.equal(new Set(draw.rows.map(r=>r.speaker)).size,8);
  for(const controls of [0,2]){
    const excluded=[draw.rows[3].id];
    const next=sampler.samplePpc(records,{...opts,controls,excluded});
    assert.ok(!ids(next).includes(excluded[0]));
    assert.deepEqual(ids(next).slice(0,controls),ids(draw).slice(0,controls));
  }
});
test('diversity penalizes repeat vectors',()=>{
  const draw=diversity=>sampler.samplePpc(pool,{...options,controls:0,diversity,limit:2},index).rows;
  assert.ok(draw(0).every(r=>r.row!==8));
  assert.equal(draw(.8)[1].row,8);
});
test('active rounds freeze controls, retire old candidates and explore uncertainty',()=>{
  const previous=sampler.samplePpc(pool,options,index);
  const excluded=previous.rows.slice(1).map(r=>r.id);
  const feedback={[excluded[0]]:1,[excluded[1]]:0};
  const next=sampler.samplePpc(pool,{...options,feedback,excluded},index);
  assert.deepEqual(previous.rows[0],next.rows[0]);
  assert.ok(next.rows.every(r=>!excluded.includes(r.id)));
  assert.ok(next.semanticIndex.trained);
  assert.equal(next.rows[4].retrieval.acquisition,'uncertainty');
  const predict=hybrid.fitRelevance(new Map([['positive',[1,0]],['negative',[0,1]]]),{positive:1,negative:0});
  assert.ok(predict([1,0])>.5 && predict([0,1])<.5);
  assert.equal(hybrid.fitRelevance(index.vectors,{[excluded[0]]:1}),null);
});
test('frontier review reranks hybrid picks without controls, metadata or labels',async()=>{
  const batch=sampler.samplePpc(pool,options,index);
  const result=await ranker.rankBatch(batch,async(url,{body})=>{
    const sent=JSON.parse(JSON.parse(body).input);
    assert.equal(sent.length,5);
    assert.ok(sent.every(r=>!r.retrieval&&!r.matches&&!r.feedback&&!r.speaker&&r.id!==batch.rows[0].id));
    const results=sent.map((r,i)=>({id:r.id,accept:true,reason:'test',evidence:i,context:4,utility:4}));
    return {ok:true,json:async()=>({status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify({results})}]}]})};
  });
  const ordered=sampler.rankedPpc(batch,result,1);
  assert.equal(ordered[0].id,batch.rows.at(-1).id);
  assert.ok(ordered[0].chosen);
});

test('expanded pool packages aligned vectors and rejects a stale index',async t=>{
  const {mkdtemp,writeFile,rm}=await import('node:fs/promises');
  const {tmpdir}=await import('node:os');
  const {join}=await import('node:path');
  const {createHash}=await import('node:crypto');
  const {gunzipSync}=await import('node:zlib');
  const {pack}=await import('../scripts/pack-supabase-ppc.cjs');
  const root=await mkdtemp(join(tmpdir(),'ppc-expanded-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const payload=JSON.stringify({language:'en',pool,shards:[{drawn:pool.length}]});
  const digest=createHash('sha256').update(payload).digest('hex');
  const record={digest,queries:['a','b','c','d','e'],vectors:Buffer.alloc((pool.length+5)*384,1).toString('base64')};
  await writeFile(join(root,'ppc-en.json'),payload);
  await writeFile(join(root,'index-en.json'),JSON.stringify(record));
  const expanded=JSON.parse(gunzipSync(pack(root,'en',true).blob));
  assert.equal(expanded.frame.expanded,true);
  assert.equal(expanded.frame.digest,expanded.index.digest);
  const decoded=hybrid.decodePpcIndex(expanded.index,expanded.pool,'en');
  for(const method of [{method:'random'},{method:'baseline'},{method:'hybrid',diversity:0},{method:'hybrid',diversity:.35}]){
    assert.ok(sampler.samplePpc(expanded.pool,{...options,...method},decoded).rows.length>1);
  }
  await writeFile(join(root,'ppc-en.json'),payload+' ');
  assert.throws(()=>pack(root,'en',true),/Invalid PPC snapshot/);
});

test('overlap uses distinct sentence IDs, including empty draws',()=>{
  const matrix=hybrid.ppcOverlap([{ids:['a','a','b']},{ids:['b','c']},{ids:[]}]);
  assert.deepEqual(matrix[0][1],{shared:1,union:3});
  assert.deepEqual(matrix[1][0],matrix[0][1]);
  assert.equal(matrix[0][0].shared,2);
  assert.equal(matrix[2][2].union,0);
});
test('semantic distribution counts each pair once and detects missing vectors',()=>{
  const rows=['a','b','c'].map(id=>({id}));
  const vectors=new Map([['a',[1,0]],['b',[1,0]],['c',[-1,0]]]);
  assert.deepEqual(hybrid.ppcSimilarity(rows,vectors),{bins:[2,0,0,0,1],count:3,closest:{score:1,i:1,j:0}});
  assert.equal(hybrid.ppcSimilarity(rows.slice(0,1),vectors).closest,null);
  vectors.delete('b');
  assert.equal(hybrid.ppcSimilarity(rows,vectors),null);
});

for(const method of ['coverage','dpp']){
  test(method+' is reproducible, shares controls and respects exclusions and speaker caps',()=>{
    const rows=pool.map((r,i)=>({...r,date:i%2?'1985':'2003',speaker:'speaker'+(i%10)}));
    const config={...options,method,strata:'decade',perSpeaker:1,excluded:['en-8-r8']};
    const draw=sampler.samplePpc(rows,config,index);
    assert.deepEqual(draw,sampler.samplePpc(rows,config,index));
    assert.deepEqual(draw.rows[0],sampler.samplePpc(rows,options,index).rows[0]);
    assert.equal(new Set(draw.rows.map(r=>r.speaker)).size,6);
    assert(!draw.rows.some(r=>r.row===8));
    assert.equal(draw.semanticIndex.objective,method);
    assert(draw.rows.slice(1).every(r=>Number.isFinite(r.retrieval.score)));
    assert.deepEqual(new Set(draw.rows.slice(1,3).map(r=>r.date)),new Set(['1985','2003']));
    assert.throws(()=>sampler.samplePpc(rows,config),/index/);
  });
}
test('coverage represents the majority first, then the uncovered direction',()=>{
  const draw=sampler.samplePpc(pool,{...options,method:'coverage',controls:0},index);
  assert.equal(draw.semanticIndex.anchors.length,pool.length);
  assert.deepEqual(draw.rows.map(r=>r.retrieval.score),[17/18,1/18,0,0,0]);
  assert.equal(draw.rows[1].row,8);
});
test('DPP gain agrees with the regularized determinant on orthogonal and repeated vectors',()=>{
  const draw=sampler.samplePpc(pool,{...options,method:'dpp',controls:0},index);
  assert.equal(draw.rows[1].row,8);
  const gains=draw.rows.map(({retrieval:r})=>Math.exp(r.score-2*r.relevance));
  assert(Math.abs(gains[0]-1.01)<1e-8 && Math.abs(gains[1]-1.01)<1e-8);
  assert(Math.abs(gains[2]-(1.01-1/1.01))<1e-8);
});
