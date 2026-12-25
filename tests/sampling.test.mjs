import test from 'node:test';
import assert from 'node:assert/strict';
import sampler from '../src/shared/sampling.js';
import ranker from '../scripts/rank-ppc.cjs';
const options = {seed:'a',from:1950,to:2026,party:'',controls:2,limit:5};
const pool = Array.from({length:24},(_,i)=>({id:String(i),doc:String(i>>1),party:i%2?'X':'Y',
  text:'Gewisse Leute und Arbeitnehmer '+i,date:i%3?'1994':'1962',before:'A',after:'B'}));
const batch = sampler.samplePpc(pool,options);
test('all-source PPC filtering separates countries and document units',()=>{
  const data=pool.map((r,i)=>({...r,language:'de',country:i<8?'AT':'DE',granularity:i<12?'speech':'segment',
    doc_type:i<12?'parliamentary_speech':'news',house:i<8?'Nationalrat':i<12?'Bundestag':''}));
  const draw=extra=>sampler.samplePpc(data,{...options,...extra});
  assert.equal(draw({country:'AT'}).eligible,8);
  assert.equal(draw({doc_type:'news',granularity:'speech'}).eligible,0);
  assert.equal(draw({house:'Bundestag'}).eligible,4);
  assert.equal(draw({country:'DE',doc_type:'news'}).eligible,12);
});
test('same document offsets on different PPC rows keep separate matches and identities',()=>{
  const rows=['women on the move','unrelated statement','refugees are here'].map((text,row)=>({
    text,row,id:'shared@0',doc:'shared',date:'1984',language:'en',speaker:'A'
  }));
  const config={...options,controls:0,language:'en',terms:{explicit:'women, refugee*'}};
  const draw=sampler.samplePpc(rows,config);
  assert.equal(draw.rows.length,2);
  assert.equal(new Set(draw.rows.map(r=>r.id)).size,2);
  assert.ok(draw.rows.every(r=>r.text.includes(r.matches.explicit)));
  assert.equal(sampler.samplePpc(rows,{...config,perSpeaker:1}).rows.length,1);
});
test('all PPC languages match local terms and preserve overlaps without double counting',()=>{
  for (const [language,text] of Object.entries({de:'FLÜCHTLINGE',en:'REFUGEES',it:'RIFUGIATI',pl:'UCHODŹCY',tr:'İŞÇİLER'})) {
    const profile=sampler.ppcProfiles[language];
    const terms={explicit:profile.terms[1],custom:text};
    const draw=sampler.samplePpc([{...pool[0],text,language}],{...options,language,controls:0,terms});
    assert.equal(draw.rows.length,1);
    assert.deepEqual(Object.keys(draw.rows[0].matches),['explicit','custom']);
  }
});
test('eligibility filters and strata preserve quotas under shortages',()=>{
  const data=pool.map((r,i)=>({...r,house:'Commons',source:i%2?'A':'B',language:'en'}));
  const config={...options,language:'en',terms:{custom:'Leute',solidarity:'missing'},strata:'source',house:'Commons'};
  const draw=sampler.samplePpc(data,config);
  assert.equal(new Set(draw.rows.slice(0,2).map(r=>r.source)).size,2);
  assert.equal(draw.rows.filter(r=>r.group==='custom').length,5);
  assert.equal(sampler.samplePpc(data,{...config,house:'Lords'}).eligible,0);
  assert.ok(sampler.samplePpc(data,{...config,source:'B'}).rows.every(r=>r.source==='B'));
  assert.throws(()=>sampler.samplePpc(data,{...config,terms:{custom:'.*'}}));
});
test('speech caps span controls and both retrieval groups, with counts by decade',()=>{
  const single = pool.map(r=>({...r,doc:'one'}));
  const draw = sampler.samplePpc(single,{...options,perSpeech:3});
  assert.deepEqual(draw.rows.map(r=>r.group),['control','control','indirect']);
  assert.equal(draw.speeches,1);
  const totals = field=>Object.values(draw.decades).reduce((n,d)=>n+d[field],0);
  assert.equal(totals('eligible'),single.length);
  assert.equal(totals('control'),2);
  assert.equal(totals('indirect'),1);
  for (const perSpeech of [0,-1,1.5,501]) assert.throws(()=>sampler.samplePpc(single,{...options,perSpeech}));
});
test('numeric seed preserves the original pilot draw and controls-only mode skips retrieval',()=>{
  const numeric = {...options,seed:3437729852};
  assert.deepEqual(sampler.samplePpc(pool,numeric).rows,sampler.samplePpc(pool,{...options,seed:'Bundestag'}).rows);
  const draw = sampler.samplePpc(pool,{...numeric,limit:0});
  assert.equal(draw.rows.length,2);
  assert.ok(draw.rows.every(r=>r.group==='control'));
});
test('seeded sampling deduplicates, filters, reserves controls and limits speech reuse',()=>{
  assert.deepEqual(batch.rows,sampler.samplePpc([...pool,pool[0]],options).rows);
  assert.equal(batch.rows.length,7);
  assert.equal(new Set(batch.rows.map(r=>r.doc)).size,7);
  assert.equal(batch.rows.filter(r=>r.group==='control').length,2);
  const filtered = sampler.samplePpc(pool,{...options,party:'X',to:1970});
  assert.ok(filtered.rows.length && filtered.rows.every(r=>r.party==='X'&&r.date==='1962'));
  assert.throws(()=>sampler.samplePpc(pool,{...options,controls:-1}));
});
test('model call excludes controls, retrieval information and names, then ranks by rubric',async()=>{
  const review = await ranker.rankBatch(batch,async(url,{body})=>{
    const sent = JSON.parse(JSON.parse(body).input);
    assert.deepEqual(sent.map(r=>r.id),batch.rows.slice(2).map(r=>r.id));
    assert.ok(sent.every(r=>!r.party&&!r.group&&!r.speaker));
    const results = sent.map(({id},i)=>({id,evidence:i,context:4,utility:4,reason:'sample',accept:i!==4}));
    return {ok:true,json:async()=>({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({results})}]}]})};
  });
  const ranked = sampler.rankedPpc(batch,review,1);
  assert.deepEqual(ranked.filter(r=>r.chosen).map(r=>r.score),[11]);
  assert.equal(ranked.filter(r=>r.qualified).length,2);
  review.results[0].id = review.results[1].id;
  assert.throws(()=>sampler.rankedPpc(batch,review,1));
});
test('incomplete reviews and invalid scores fail closed',()=>{
  assert.throws(()=>sampler.rankedPpc(batch,{model:'x',results:[]},5));
  const results=batch.rows.slice(2).map(({id})=>({id,evidence:5,context:4,utility:4,reason:'',accept:true}));
  assert.throws(()=>sampler.rankedPpc(batch,{model:'x',results},5));
});
