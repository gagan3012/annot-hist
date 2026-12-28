// Matched draws on the private expanded snapshots. No calls to a model or database.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {ppcProfiles,samplePpc,eligiblePpc}=require('../src/shared/sampling.js');
const {decodePpcIndex}=require('../src/shared/hybrid.js');
const {vendi}=require('../src/shared/research.js');
const root=path.resolve('dist/full-ppc/draw-2027-10000');
const languages=Object.keys(ppcProfiles),seeds=Number(process.env.PPC_SEEDS||30);
const limit=Number(process.env.PPC_K||38),strata=process.env.PPC_STRATA||'decade';
assert(Number.isInteger(seeds)&&seeds>0&&Number.isInteger(limit)&&limit>=2&&limit<=496);
assert(['decade','random'].includes(strata));
const out=path.resolve('dist','c1-'+strata+'-'+limit+'-'+seeds);
const methods=['random','baseline','plain','hybrid','coverage','dpp','ordered','adaptive'];
const mean=a=>a.reduce((s,x)=>s+x,0)/a.length;
function distribution(rows,key){
  const m=new Map();
  for(const r of rows)m.set(key(r),(m.get(key(r))||0)+1/rows.length);
  return m;
}
function jsd(p,q){
  let total=0;
  for(const k of new Set([...p.keys(),...q.keys()])){
    const a=p.get(k)||0,b=q.get(k)||0;
    if(a)total+=a*Math.log2(2*a/(a+b))/2;
    if(b)total+=b*Math.log2(2*b/(a+b))/2;
  }
  return total;
}
function evaluate(language){
  const raw=fs.readFileSync(path.join(root,'ppc-'+language+'.json'));
  const {pool,revision}=JSON.parse(raw);
  const record=JSON.parse(fs.readFileSync(path.join(root,'index-'+language+'.json')));
  assert.equal(record.digest,createHash('sha256').update(raw).digest('hex'));
  const index=decodePpcIndex(record,pool,language),details=[];
  const terms=Object.fromEntries(['indirect','explicit','general','exclusion','solidarity'].map((k,i)=>[k,ppcProfiles[language].terms[i]]));
  const base={language,terms,from:0,to:9999,strata,controls:4,limit,perSpeech:1,vendiThreshold:2};
  const eligible=eligiblePpc(pool,base).rows;
  const decade=r=>r.date.slice(0,3),party=r=>r.party||'unknown';
  const periods=distribution(eligible,decade),parties=distribution(eligible,party);
  for(let seed=1;seed<=seeds;seed++){
    let controls;
    for(const method of methods){
      const start=performance.now();
      const draw=samplePpc(pool,{...base,seed,method:method==='plain'?'hybrid':method,diversity:method==='plain'?0:.35},index);
      const ms=performance.now()-start;
      const fixed=draw.rows.slice(0,4).map(r=>r.id);
      controls??=fixed;assert.deepEqual(fixed,controls);
      assert.equal(draw.rows.length,limit+4);
      for(const k of ['row','id'])assert.equal(new Set(draw.rows.map(r=>r[k])).size,limit+4);
      const rows=draw.rows.slice(4),ids=rows.map(r=>r.id),vectors=ids.map(id=>index.vectors.get(id));
      let cosine=0,near=0,pairs=0;
      for(let i=0;i<limit;i++)for(let j=0;j<i;j++){
        let dot=0;
        for(let k=0;k<384;k++)dot+=vectors[i][k]*vectors[j][k];
        cosine+=dot;near+=Number(dot>=.8);pairs++;
      }
      details.push({language,seed,method,ild:1-cosine/pairs,vendi:vendi(vectors),nearPairRate:near/pairs,
        decadeJSD:jsd(periods,distribution(rows,decade)),partyJSD:jsd(parties,distribution(rows,party)),
        speakers:new Set(rows.map(r=>r.speaker).filter(Boolean)).size,
        noCue:rows.filter(r=>!Object.keys(r.matches||{}).length).length/limit,
        ms,reranked:draw.semanticIndex?.reranked,controls,ids});
    }
    if(seed%5===0)console.log(language,seed);
  }
  fs.writeFileSync(path.join(out,language+'.json'),JSON.stringify({revision,digest:record.digest,base,seeds,eligible:eligible.length,details}));
}
async function run(){
  fs.mkdirSync(out,{recursive:true});
  await Promise.all(languages.map(language=>new Promise((resolve,reject)=>{
    const child=require('node:child_process').fork(__filename,[language]);
    child.on('error',reject);
    child.on('exit',code=>code===0?resolve():reject(Error(language+' failed')));
  })));
  const all=languages.flatMap(l=>JSON.parse(fs.readFileSync(path.join(out,l+'.json'))).details);
  const summary=[];
  for(const language of [...languages,'macro'])for(const method of methods){
    const rows=all.filter(r=>r.method===method&&(language==='macro'||r.language===language));
    const stats={language,method,n:rows.length};
    for(const k of ['ild','vendi','nearPairRate','decadeJSD','partyJSD','speakers','noCue','ms']){
      const avg=mean(rows.map(r=>r[k]));
      stats[k]=avg;stats[k+'SD']=Math.sqrt(mean(rows.map(r=>(r[k]-avg)**2)));
    }
    stats.uniqueIDs=new Set(rows.flatMap(r=>r.ids)).size;
    stats.reranked=method==='adaptive'?rows.filter(r=>r.reranked).length:'';
    summary.push(stats);
  }
  for(const [file,data] of [['summary',summary],['runs',all]]){
    const keys=Object.keys(data[0]).filter(k=>!['ids','controls'].includes(k));
    fs.writeFileSync(path.join(out,file+'.csv'),[keys.join(','),...data.map(r=>keys.map(k=>r[k]).join(','))].join('\n')+'\n');
  }
  console.log(out,all.length,'draws');
}
if(process.argv[2]){assert(languages.includes(process.argv[2]));evaluate(process.argv[2]);}else run();
