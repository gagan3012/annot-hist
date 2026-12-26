// Compare all nine methods against the same cached frame. Controls never enter candidate metrics.
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {samplePpc,ppcProfiles}=require('../src/shared/sampling.js');
const {decodePpcIndex}=require('../src/shared/hybrid.js');
const {tensorSolve}=require('./research-api.cjs');
const root=path.resolve('dist/full-ppc',process.env.PPC_DRAW||'draw-2027-2000');
const results=[];
const engine=process.env.QMAC_ENGINE||'js';
for(const language of Object.keys(ppcProfiles)){
  const raw=fs.readFileSync(path.join(root,'ppc-'+language+'.json'));
  const {pool}=JSON.parse(raw);
  const record=JSON.parse(fs.readFileSync(path.join(root,'index-'+language+'.json')));
  assert.equal(record.digest,createHash('sha256').update(raw).digest('hex'));
  const index=decodePpcIndex(record,pool,language);
  const terms=Object.fromEntries(['indirect','explicit','general','exclusion','solidarity'].map((k,i)=>[k,ppcProfiles[language].terms[i]]));
  const options={language,terms,from:0,to:9999,seed:1,controls:4,limit:38,strata:'decade',perSpeech:1};
  let controls;
  for(const name of ['random','baseline','plain','hybrid','coverage','dpp','ordered','adaptive','qmac']){
    const start=performance.now();
    const batch=samplePpc(pool,{...options,method:name==='plain'?'hybrid':name,diversity:name==='plain'?0:.35,qmac:{engine}},index,
      name==='qmac'&&engine!=='js'?{solve:tensorSolve}:{});
    const seconds=+(0.001*(performance.now()-start)).toFixed(3);
    const ids=batch.rows.slice(0,4).map(r=>r.id);
    controls??=ids;
    assert.deepEqual(ids,controls);
    assert.equal(batch.rows.length,42);
    assert.equal(new Set(batch.rows.map(r=>r.id)).size,42);
    assert.equal(new Set(batch.rows.map(r=>r.row)).size,42);
    const candidates=batch.rows.slice(4);
    let cosine=0;
    for(let i=0;i<candidates.length;i++)for(let j=0;j<i;j++){
      const x=index.vectors.get(candidates[i].id),y=index.vectors.get(candidates[j].id);
      for(let c=0;c<x.length;c++)cosine+=x[c]*y[c];
    }
    const meta=batch.semanticIndex;
    results.push({language,name,seconds,cosine:+(cosine/(candidates.length*(candidates.length-1)/2)).toFixed(4),engine:meta?.engine,steps:meta?.steps,
      bestStep:meta?.bestStep,ess:meta?.ess,reranked:meta?.reranked,digest:record.digest,controls,ids:candidates.map(r=>r.id)});
    console.log(language,name,seconds,meta?.steps||'');
  }
}
fs.writeFileSync(path.join(root,'research-runs.json'),JSON.stringify(results,null,2));
