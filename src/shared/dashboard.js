const dashboardMethods={
  random:'Seeded random',baseline:'Keyword quotas',plain:'Hybrid retrieval',hybrid:'Hybrid + MMR',
  coverage:'Semantic coverage',dpp:'Relevance DPP',ordered:'Ordered semantic diversity',adaptive:'Adaptive diversification'
};
const dashboardOutcomes={
  relevant:'Relevance yield',implicit:'Implicit or mixed bias',insinuation:'Insinuation',
  implicitGroup:'Implicit group reference',uncertain:'Uncertain relevance',contextMissing:'Insufficient context'
};

// Only the numeric benchmark summary ships with the interface.
function benchmarkRows(csv){
  const [header,...lines]=csv.trim().split(/\r?\n/).map(line=>line.split(','));
  const rows=new Map();
  for(const [language,method,...values] of lines){
    const key=language+'/'+method;
    if(rows.has(key)||!Object.hasOwn(dashboardMethods,method)||values.length!==header.length-2||
      values.some(v=>!v.trim()||!Number.isFinite(Number(v))))throw Error('Invalid benchmark row '+key);
    rows.set(key,Object.fromEntries(values.map((v,i)=>[header[i+2],Number(v)])));
  }
  return rows;
}

// Match the organizer's audit to the immutable assignment snapshot before
// attributing any judgments. A response can contain multiple passages.
function dashboardScores(data,sources){
  const {screeningScores:score,screeningComplete:complete}=typeof module==='undefined'?
    {screeningScores,screeningComplete}:require('./workflow.js');
  const batches=[];
  let skipped=0;
  if(data.workflowDirection!=='screening')return {batches,skipped:1};
  for(const item of data.passages){
    const source=sources.get(item.id),key=source?.samplingAudit?.screening;
    if(!key||key.language!==data.language||source.text!==item.text||
      item.units.length!==key.ids.length||new Set(key.ids).size!==key.ids.length||
      item.units.some((u,i)=>u.metadata?.candidate_id!==key.ids[i]||
        u.start!==source.sampleUnits[i]?.start||u.end!==source.sampleUnits[i]?.end)){
      skipped++;continue;
    }
    const entries=(item.annotations.A?.sentences||[]).filter(e=>Number.isInteger(e.index)&&e.index>=0&&e.index<key.ids.length&&
      e.cycle==='C1'&&e.saved&&complete({...e,kind:e.decision}));
    const saved=new Set(entries.map(e=>e.index)).size;
    const votes=new Map(entries.map(e=>[key.ids[e.index],{decision:e.decision,...e.screening}]));
    const identity=(data.annotatorEmail||data.assignedAnnotator||'').trim().toLowerCase();
    batches.push({language:key.language,pool:item.id,copy:data.copyId,title:source.title,name:data.copyName,
      votes,key,rater:identity||data.copyId,criteria:data.cyclePlan?.criteria?.trim()||'',iteration:data.cyclePlan?.iteration,
      saved,total:key.ids.length,expanded:!!source.samplingAudit.frame?.expanded,
      scores:score(key,entries).filter(r=>r.method==='controls'||Object.hasOwn(dashboardMethods,r.method))});
  }
  return {batches,skipped};
}

// Aggregate judgments within each language. Macro rates weight languages
// equally. Missing languages never enter the denominator as zeros.
function dashboardSummary(batches,languages,partial){
  const methods=[...Object.keys(dashboardMethods),'controls'];
  const fields=Object.keys(dashboardOutcomes);
  const rows=new Map();
  for(const language of languages)for(const method of methods){
    const samples=batches.filter(b=>b.language===language).flatMap(b=>b.scores.filter(s=>s.method===method));
    const scored=samples.filter(s=>s.saved>0&&(partial||s.saved===s.total));
    const sum=(list,k)=>list.reduce((n,r)=>n+r[k],0);
    const n=sum(scored,'saved');
    const counts=Object.fromEntries(fields.map(k=>[k,sum(scored,k)]));
    const rates=Object.fromEntries(fields.map(k=>[k,n?counts[k]/n:null]));
    rows.set(language+'/'+method,{counts,rates,n,saved:sum(samples,'saved'),total:sum(samples,'total'),languages:Number(n>0)});
  }
  for(const method of methods){
    const all=languages.map(l=>rows.get(l+'/'+method)),present=all.filter(r=>r.n);
    const sum=k=>all.reduce((n,r)=>n+r[k],0);
    const rates=Object.fromEntries(fields.map(k=>[k,present.length?
      present.reduce((n,r)=>n+r.rates[k],0)/present.length:null]));
    rows.set('macro/'+method,{rates,n:sum('n'),saved:sum('saved'),total:sum('total'),languages:present.length});
  }
  return rows;
}
const agreementQuestions={decision:'Relevance',bias:'Bias',insinuation:'Insinuation',group:'Group reference',context:'Context sufficiency'};

function screeningGroups(batches){
  const groups=new Map();
  for(const b of batches){
    const id=JSON.stringify([b.language,b.pool,b.iteration,b.criteria]);
    if(!groups.has(id))groups.set(id,[]);
    groups.get(id).push(b);
  }
  return [...groups.values()];
}

// Nominal Krippendorff alpha weights each comparable item by its number
// of raters. Pairwise agreement instead counts every unordered pair.
function screeningAgreement(group,method='all'){
  if(screeningGroups(group).length!==1)throw Error('Choose one C1 pool and protocol.');
  const key=group[0].key;
  const ids=method==='all'?key.ids:method==='controls'?key.controls:key.methods[method];
  const rows=[];
  const contributing=new Set();
  let conflicts=0;
  for(const id of ids){
    const reviewers=new Map();
    for(const {rater,votes} of group){
      const answer=votes.get(id);
      if(!answer)continue;
      if(!reviewers.has(rater))reviewers.set(rater,answer);
      else if(Object.keys(agreementQuestions).some(k=>reviewers.get(rater)?.[k]!==answer[k]))reviewers.set(rater,null);
    }
    const row=[...reviewers.values()].filter(Boolean);
    conflicts+=reviewers.size-row.length;
    if(row.length>=2){
      rows.push(row);
      for(const [rater,vote] of reviewers)if(vote)contributing.add(rater);
    }
  }
  const pairs=rows.reduce((n,row)=>n+row.length*(row.length-1)/2,0);
  const scores=Object.keys(agreementQuestions).map(field=>{
    let n=0,disagree=0,weighted=0;
    const pooled=new Map();
    for(const row of rows){
      const counts=new Map();
      let differences=0,seen=0;
      for(const vote of row){
        const value=vote[field],count=counts.get(value)||0;
        differences+=seen++-count;
        counts.set(value,count+1);
        pooled.set(value,(pooled.get(value)||0)+1);
      }
      n+=row.length;
      disagree+=differences;
      weighted+=2*differences/(row.length-1);
    }
    const expected=[...pooled.values()].reduce((sum,c)=>sum+c*(n-c),0);
    return {field,observed:pairs?1-disagree/pairs:null,alpha:expected?1-weighted*(n-1)/expected:null};
  });
  return {items:rows.length,total:ids.length,pairs,conflicts,raters:contributing.size,scores};
}
if(typeof module!=='undefined')module.exports={dashboardMethods,dashboardOutcomes,benchmarkRows,dashboardScores,dashboardSummary,screeningGroups,screeningAgreement};
