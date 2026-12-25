// Matched candidate-pool comparison. No endpoint calls or paid reranking.
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {ppcProfiles,samplePpc,cuePatterns}=require('../src/shared/sampling.js');
const {decodePpcIndex}=require('../src/shared/hybrid.js');
const root=path.resolve('dist/full-ppc',process.env.PPC_DRAW||'draw-2027-2000');
const languages=Object.keys(ppcProfiles);
const methods=['Random','Keyword','Hybrid','Hybrid + diversity','Semantic coverage','Relevance DPP'];
const totals=[],details=[],aggregates=[];
const mean=xs=>xs.reduce((a,b)=>a+b,0)/xs.length;
const round=x=>Number(x.toFixed(3));
const columns=['candidates','withoutCue','dates','sources','namedSpeakers','pairCosine','overlapWithKeyword'];
const nSeeds=Number(process.env.PPC_SEEDS||10);
assert(Number.isInteger(nSeeds)&&nSeeds>0);
const unique=(rows,key)=>new Set(rows.map(r=>r[key]).filter(Boolean)).size;
function metrics(rows,patterns,index,lexical,language) {
  const vectors=rows.map(r=>index.vectors.get(r.id));
  // Mean cosine across distinct pairs of unit-normalized vectors.
  const sum=new Float64Array(384);
  for(const vector of vectors) for(let i=0;i<384;i++) sum[i]+=vector[i];
  const n=rows.length;
  const pairCosine=(sum.reduce((s,x)=>s+x*x,0)-n)/(n*(n-1));
  return {candidates:n,withoutCue:rows.filter(r=>!patterns.some(rx=>rx.test(r.text.normalize('NFC').toLocaleLowerCase(language)))).length,
    dates:unique(rows,'date'),sources:unique(rows,'source'),namedSpeakers:unique(rows,'speaker'),pairCosine,
    overlapWithKeyword:rows.filter(r=>lexical.has(r.id)).length};
}
for(const language of languages) {
  const raw=fs.readFileSync(path.join(root,'ppc-'+language+'.json'));
  const data=JSON.parse(raw),pool=data.pool;
  const record=JSON.parse(fs.readFileSync(path.join(root,'index-'+language+'.json')));
  assert.equal(record.digest,createHash('sha256').update(raw).digest('hex'));
  assert.equal(data.shards.reduce((a,r)=>a+r.rows,0),data.rows);
  assert.equal(data.shards.reduce((a,r)=>a+r.drawn,0),pool.length);
  const index=decodePpcIndex(record,pool,language);
  const terms=Object.fromEntries(['indirect','explicit','general','exclusion','solidarity'].map((k,i)=>[k,ppcProfiles[language].terms[i]]));
  const patterns=Object.values(cuePatterns(language,terms));
  const meta={language,rows:data.rows,files:data.shards.length,contributingFiles:data.shards.filter(s=>s.drawn).length,
    datedLengthScreen:data.shards.reduce((n,s)=>n+s.eligible,0),embedded:pool.length,sources:unique(pool,'source'),
    dates:unique(pool,'date'),types:[...new Set(pool.map(r=>r.doc_type))],countries:[...new Set(pool.map(r=>r.country))],
    revision:data.revision,firstSeed:data.seed,digest:record.digest};
  totals.push(meta);
  for(let seed=1;seed<=nSeeds;seed++) {
    const options={language,terms,from:0,to:9999,seed,strata:'decade',limit:38,controls:4,perSpeech:1};
    const keyword=samplePpc(pool,options);
    meta.uniqueEligible=keyword.eligible;
    const arms=[samplePpc(pool,{...options,controls:42,limit:0}),keyword,
      ...[0,.35].map(diversity=>samplePpc(pool,{...options,method:'hybrid',diversity},index)),
      ...['coverage','dpp'].map(method=>samplePpc(pool,{...options,method},index))];
    const controls=keyword.rows.slice(0,4).map(r=>r.id);
    const lexical=new Set(keyword.rows.slice(4).map(r=>r.id));
    for(const [i,draw] of arms.entries()){
      assert.deepEqual(draw.rows.slice(0,4).map(r=>r.id),controls);
      assert.equal(new Set(draw.rows.map(r=>r.row)).size,draw.rows.length);
      const rows=draw.rows.slice(4);
      assert.equal(rows.length,38,language+' has insufficient candidates');
      details.push({language,seed,method:methods[i],...metrics(rows,patterns,index,lexical,language),controls,ids:rows.map(r=>r.id)});
    }
  }
  for(const method of methods){
    const runs=details.filter(d=>d.language===language&&d.method===method);
    aggregates.push({language,method,...Object.fromEntries(columns.map(k=>[k,round(mean(runs.map(r=>r[k])))])),
      distinctAcrossRuns:new Set(runs.flatMap(r=>r.ids)).size});
  }
  console.log(language,meta.rows,meta.embedded,meta.contributingFiles,'files with selections');
}
const manifest=JSON.parse(fs.readFileSync(path.join(root,'../manifest.json')));
const expected=manifest.siblings.filter(r=>r.rfilename.endsWith('.parquet')).map(r=>r.rfilename).sort();
assert.deepEqual(languages.flatMap(l=>JSON.parse(fs.readFileSync(path.join(root,'ppc-'+l+'.json'))).shards.map(r=>r.shard)).sort(),expected);
assert.ok(totals.every(t=>t.revision===manifest.sha));
for(const method of methods){
  const runs=details.filter(r=>r.method===method);
  aggregates.push({language:'macro',method,...Object.fromEntries(columns.map(k=>[k,round(mean(runs.map(r=>r[k])))])),distinctAcrossRuns:''});
}
function csv(filename,rows){
  const fields=Object.keys(rows[0]);
  fs.writeFileSync(path.join(root,filename),[fields.join(','),...rows.map(r=>fields.map(k=>JSON.stringify(Array.isArray(r[k])?r[k].join(' | '):r[k])).join(','))].join('\n')+'\n');
}
csv('coverage.csv',totals);
csv('comparison.csv',aggregates);
fs.writeFileSync(path.join(root,'runs.json'),JSON.stringify({totals,aggregates,details},null,2));
console.table(aggregates.slice(-methods.length));
