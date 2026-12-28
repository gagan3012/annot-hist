// Analyze completed draws without rerunning retrieval. No source texts in CSVs.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {ppcProfiles,eligiblePpc}=require('../src/shared/sampling.js');
const {decodePpcIndex}=require('../src/shared/hybrid.js');
const root=path.resolve('dist/full-ppc/draw-2027-10000');
const out=path.resolve(process.argv[2]||'dist/c1-decade-38-30');
const avg=a=>a.reduce((s,x)=>s+x,0)/a.length;
const mean=vs=>{
  const m=new Float64Array(384);
  for(const v of vs)for(let j=0;j<384;j++)m[j]+=v[j];
  for(let j=0;j<384;j++)m[j]/=vs.length;
  return m;
};
function cluster(vectors){
  // Spherical k-means, 32 initial exemplars chosen without replacement, seed 2027.
  const keys=[...vectors.keys()];
  let seed=2027;
  for(let i=keys.length-1;i>0;i--){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    const j=Math.floor(seed/4294967296*(i+1));
    [keys[i],keys[j]]=[keys[j],keys[i]];
  }
  let centers=keys.slice(0,32).map(k=>vectors.get(k));
  const bins=new Map();
  for(let t=0;t<15;t++){
    const groups=centers.map(()=>[]);
    let changed=false;
    for(const [key,v] of vectors){
      let best=-Infinity,win=0;
      for(let i=0;i<centers.length;i++){
        const c=centers[i];let dot=0;
        for(let j=0;j<384;j++)dot+=v[j]*c[j];
        if(dot>best){best=dot;win=i;}
      }
      if(bins.get(key)!==win)changed=true;
      bins.set(key,win);groups[win].push(v);
    }
    if(!changed)break;
    centers=groups.map((g,i)=>{
      if(!g.length)return centers[i];
      const m=mean(g),norm=Math.hypot(...m)||1;
      return Float32Array.from(m,x=>x/norm);
    });
  }
  return bins;
}
function overlap(a,b){
  let n=0;
  for(const id of a)if(b.has(id))n++;
  return n/(a.size+b.size-n);
}
const results=[],budgets=[];
for(const language of Object.keys(ppcProfiles)){
  const {digest,base,details,seeds}=JSON.parse(fs.readFileSync(path.join(out,language+'.json')));
  const raw=fs.readFileSync(path.join(root,'ppc-'+language+'.json'));
  assert.equal(createHash('sha256').update(raw).digest('hex'),digest);
  const {pool}=JSON.parse(raw);
  const record=JSON.parse(fs.readFileSync(path.join(root,'index-'+language+'.json')));
  assert.equal(record.digest,digest);
  const index=decodePpcIndex(record,pool,language);
  const text=new Map(eligiblePpc(pool,base).rows.map(r=>[language+'-'+r.row+'-'+r.id,r.text]));
  const vectors=new Map([...text.keys()].map(k=>[k,index.vectors.get(k)]));
  const center=mean([...vectors.values()]),clusters=cluster(vectors);
  const count=new Set(clusters.values()).size;
  const methods=[...new Set(details.map(r=>r.method))];
  assert.equal(methods.length,8);
  for(let seed=1;seed<=seeds;seed++){
    const draws=details.filter(r=>r.seed===seed);
    const ids=draws.flatMap(r=>r.ids),unique=new Set(ids).size;
    budgets.push({language,seed,retrieved:ids.length,unique,controls:base.controls,judgments:unique+base.controls,reuse:1-unique/ids.length});
  }
  for(const method of methods){
    const runs=details.filter(r=>r.method===method);
    const sets=runs.map(r=>new Set(r.ids)),pairs=[];
    sets.forEach((a,i)=>sets.slice(i+1).forEach(b=>pairs.push(overlap(a,b))));
    for(const r of runs){
      const m=mean(r.ids.map(id=>vectors.get(id)));
      const bigrams=r.ids.flatMap(id=>{
        const words=text.get(id).toLocaleLowerCase(language).match(/[\p{L}\p{M}\p{N}]+/gu)||[];
        return words.slice(1).map((w,i)=>words[i]+' '+w);
      });
      results.push({language,method,seed:r.seed,clusterCoverage:new Set(r.ids.map(id=>clusters.get(id))).size/count,
        linearMMD:Math.hypot(...m.map((x,i)=>x-center[i])),distinct2:new Set(bigrams).size/Math.max(1,bigrams.length),
        seedJaccard:pairs.length?avg(pairs):null,ild:r.ild,vendi:r.vendi,decadeJSD:r.decadeJSD,partyJSD:r.partyJSD,noCue:r.noCue,
        nearPairRate:r.nearPairRate,speakers:r.speakers,ms:r.ms});
    }
  }
  console.log(language,vectors.size,count);
}
function csv(name,rows){
  const keys=Object.keys(rows[0]);
  fs.writeFileSync(path.join(out,name+'.csv'),[keys.join(','),...rows.map(r=>keys.map(k=>r[k]).join(','))].join('\n')+'\n');
}
const summary=[];
for(const language of [...Object.keys(ppcProfiles),'macro'])for(const method of new Set(results.map(r=>r.method))){
  const runs=results.filter(r=>r.method===method&&(language==='macro'||language===r.language));
  const metrics=Object.fromEntries(Object.keys(results[0]).slice(3).map(k=>[k,runs[0][k]===null?'':+avg(runs.map(r=>r[k])).toFixed(5)]));
  summary.push({language,method,...metrics});
}
csv('coverage',summary);csv('pooling',budgets);csv('metrics',results);
