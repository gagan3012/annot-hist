// Retained for replicating the original fixed-window pilot.
const fs=require('node:fs');
const {createHash}=require('node:crypto');
const {ppcProfiles,samplePpc}=require('../src/shared/sampling.js');
const {decodePpcIndex,compareDraws}=require('../src/shared/hybrid.js');
const assert=require('node:assert/strict');
const reports=[];
for(const [language,p] of Object.entries(ppcProfiles)){
  const raw=fs.readFileSync(language==='de'?'dist/bundestag.json':'dist/ppc-'+language+'.json');
  const data=JSON.parse(raw);
  const pool=data.pool||data;
  const record=JSON.parse(fs.readFileSync('dist/index-'+language+'.json'));
  assert.equal(createHash('sha256').update(raw).digest('hex'),record.digest);
  const idx=decodePpcIndex(record,pool,language);
  const terms=Object.fromEntries(['indirect','explicit','general','exclusion','solidarity'].map((k,i)=>[k,p.terms[i]]));
  const options={from:1600,to:2026,language,terms,strata:'decade',limit:38,controls:4,seed:3437729852,diversity:0.35};
  const baseline=samplePpc(pool,{...options,method:'baseline'});
  const hybrid=samplePpc(pool,{...options,method:'hybrid'},idx);
  const controls=batch=>batch.rows.filter(r=>r.group==='control').map(r=>r.id);
  assert.deepEqual(controls(baseline),controls(hybrid));
  assert.equal(new Set(hybrid.rows.map(r=>r.row)).size,hybrid.rows.length);
  reports.push({language,options,digest:record.digest,controls:controls(hybrid),...compareDraws(baseline,hybrid)});
}
fs.writeFileSync('dist/retrieval-comparison.json',JSON.stringify(reports,null,2));
console.table(reports.map(({language,baseline,hybrid,overlap})=>({language,baseline:baseline.ids.length,hybrid:hybrid.ids.length,semanticOnly:hybrid.withoutCue,overlap})));
