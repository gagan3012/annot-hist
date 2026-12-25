// Evaluate saved draws on the same non-selected reference sentences per seed.
// The references come from the pool and are not an independent test corpus.
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {decodePpcIndex}=require('../src/shared/hybrid.js');
const root=path.resolve('dist/full-ppc',process.env.PPC_DRAW||'draw-2027-10000');
const read=file=>fs.readFileSync(path.join(root,file));
const hash=x=>createHash('sha256').update(x).digest('hex');
const {details,totals}=JSON.parse(read('runs.json'));
const scores=[];
for(const {language,digest} of totals){
  const raw=read('ppc-'+language+'.json');
  const record=JSON.parse(read('index-'+language+'.json'));
  assert.equal(hash(raw),digest);
  assert.equal(record.digest,digest);
  const {vectors}=decodePpcIndex(record,JSON.parse(raw).pool,language);
  const runs=details.filter(d=>d.language===language);
  const order=[...vectors.keys()].map(id=>({id,key:hash(id)})).sort((a,b)=>a.key<b.key?-1:1);
  for(const seed of new Set(runs.map(d=>d.seed))){
    const draws=runs.filter(d=>d.seed===seed);
    const excluded=new Set(draws.flatMap(d=>d.ids.concat(d.controls)));
    const refs=order.filter(r=>!excluded.has(r.id)).slice(0,256);
    assert.equal(refs.length,256);
    for(const {method,ids} of draws){
      const selected=ids.map(id=>vectors.get(id));
      let total=0;
      for(const {id} of refs){
        const x=vectors.get(id);
        let best=0;
        for(const y of selected){
          let dot=0;
          for(let j=0;j<x.length;j++)dot+=x[j]*y[j];
          best=Math.max(best,dot);
        }
        total+=best;
      }
      scores.push({language,seed,method,coverage:total/refs.length});
    }
  }
}
fs.writeFileSync(path.join(root,'semantic-coverage.json'),JSON.stringify(scores,null,2));
for(const method of new Set(scores.map(d=>d.method))){
  const values=scores.filter(d=>d.method===method);
  console.log(method,(values.reduce((a,d)=>a+d.coverage,0)/values.length).toFixed(3));
}
