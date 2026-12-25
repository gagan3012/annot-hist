// Structural diagnostic only. No human relevance labels or model predictions are used.
const {ppcProfiles,samplePpc} = require('../src/shared/sampling.js');
const fs = require('node:fs');
const groups = ['indirect','explicit','general','exclusion','solidarity'];
const mean = a=>Number((a.reduce((x,y)=>x+y,0)/a.length).toFixed(1));
for (const [language,profile] of Object.entries(ppcProfiles)) {
  const file=language==='de'?'dist/bundestag.json':'dist/ppc-'+language+'.json';
  if (!fs.existsSync(file)) {console.warn('Missing',file);continue;}
  const data=JSON.parse(fs.readFileSync(file,'utf8')), pool=data.pool||data;
  const options={language,terms:Object.fromEntries(groups.map((g,i)=>[g,profile.terms[i]])),from:1700,to:2030,seed:1,controls:4,limit:38,perSpeech:1};
  const draws=[];
  for(let seed=1;seed<=30;seed++) draws.push(samplePpc(pool,{...options,seed}).rows.filter(r=>r.group!=='control'));
  const all=draws.flat();
  const terms=new Map();
  for(const r of all) terms.set(r.matches[r.group],(terms.get(r.matches[r.group])||0)+1);
  const top=[...terms].sort((a,b)=>b[1]-a[1]).slice(0,5);
  const reference=samplePpc(pool,options);
  // Count matches before the cap and control draw, using the same term rules as the sampler.
  const normalized=new Set(),matched=new Set();
  const patterns=require('../src/shared/sampling.js').cuePatterns(language,options.terms);
  for(const r of pool) {
    const text=r.text.normalize('NFC').toLocaleLowerCase(language);
    const k=text.replace(/[^\p{L}\d]/gu,'');
    if(!k||normalized.has(k)) continue;
    normalized.add(k);
    if(Object.values(patterns).some(rx=>rx.test(text))) matched.add(k);
  }
  console.log(JSON.stringify({language,eligible:reference.eligible,matched:matched.size,
    noCuePct:Number((100*(1-matched.size/normalized.size)).toFixed(1)),
    sittingDates:new Set(pool.map(r=>r.date)).size,avgCandidates:mean(draws.map(d=>d.length)),
    avgDates:mean(draws.map(d=>new Set(d.map(r=>r.date)).size)),
    meanCountByCategory:groups.map(g=>mean(draws.map(d=>d.filter(r=>r.group===g).length))),
    uniqueIds: new Set(all.map(r=>r.id)).size, appearances:all.length,top,
    topFivePct:Number((100*top.reduce((s,r)=>s+r[1],0)/all.length).toFixed(1))}));
}
