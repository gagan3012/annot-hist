// Normalized, per-vector int8 MiniLM embeddings in the exact order of the cached PPC pool.
function vectorDot(x,y) {
  let sum=0;
  for(let i=0,n=x.length;i<n;i++) sum+=x[i]*y[i];
  return sum;
}
function decodePpcIndex(record,pool,language) {
  const raw=atob(record.vectors);
  const bytes=new Int8Array(raw.length);
  for(let i=0;i<raw.length;i++) bytes[i]=raw.charCodeAt(i);
  if(bytes.length!==(pool.length+record.queries.length)*384) throw Error('PPC index size mismatch. Rebuild the semantic index.');
  const vectors=new Map();
  const vectorAt=i=>{
    const x=bytes.subarray(i*384,(i+1)*384);
    const norm=Math.sqrt(vectorDot(x,x))||1;
    return Float32Array.from(x,v=>v/norm);
  };
  const queries=record.queries.map((_,i)=>vectorAt(i));
  pool.forEach((r,i)=>vectors.set(language+'-'+r.row+'-'+r.id,vectorAt(i+queries.length)));
  const {model,revision,digest}=record;
  return {vectors,queries,meta:{language,model,revision,digest,queries:record.queries}};
}

// L2-regularized, class-balanced logistic regression, refit after every human feedback round.
function fitRelevance(vectors,labels) {
  const training=Object.entries(labels).filter(([id,label])=>vectors.has(id) && [0,1].includes(label));
  const positive=training.filter(([,label])=>label).length;
  const negative=training.length-positive;
  if(!positive || !negative) return null;
  const w=new Float32Array(vectors.get(training[0][0]).length);
  for(let epoch=0;epoch<40;epoch++) {
    const grad=new Float32Array(w.length);
    for(const [id,label] of training) {
      const x=vectors.get(id);
      const err=(label-1/(1+Math.exp(-vectorDot(w,x))))/(2*(label?positive:negative));
      for(let i=0;i<w.length;i++) grad[i]+=err*x[i];
    }
    for(let i=0;i<w.length;i++) w[i]=0.96*w[i]+2*grad[i];
  }
  return x=>1/(1+Math.exp(-vectorDot(w,x)));
}

function hybridCandidates({rows,hits,full,options,index,add}) {
  const {vectors,queries}=index;
  const {limit,terms,strata='decade',diversity=0.35,feedback={}}=options;
  const predict=fitRelevance(vectors,feedback);
  const themes=['indirect','explicit','general','exclusion','solidarity'];
  const enabled=themes.map((name,i)=>terms[name]?.trim()?i:-1).filter(i=>i>=0);
  if (!enabled.length) throw Error('Enable at least one semantic category. Custom terms add lexical matches.');
  const candidates=[];
  for(const row of rows) {
    if(full(row)) continue;
    const x=vectors.get(row.id);
    if (!x) throw Error('Missing vector. Reindex this pool before hybrid retrieval.');
    const matches=hits.get(row)||{};
    let semantic=-Infinity,topic;
    for(const i of enabled) {
      const sim=vectorDot(x,queries[i]);
      if(sim>semantic){semantic=sim;topic=themes[i];}
    }
    const lexical=Object.keys(matches);
    const group=lexical.includes(topic)?topic:lexical[0]||topic;
    const stratum=strata==='random'?'all':strata==='year'?row.date.slice(0,4):strata==='decade'?row.date.slice(0,3):row[strata]||'unknown';
    const probability=predict?.(x);
    const relevance=0.8*semantic+Math.min(0.2,lexical.length*0.11);
    candidates.push({row,x,matches,semantic,topic,group,stratum,probability,
      relevance:predict?0.45*relevance+0.55*probability:relevance,similarity:0});
  }
  // Greedy maximal marginal relevance. Within each stratum take a diverse batch,
  // devoting every fourth acquisition to uncertain predictions once trained.
  const strataCount=new Map();
  for(let k=0;k<limit;k++) {
    let best,score=-Infinity,least=Infinity;
    const uncertainty=Boolean(predict && k%4===3);
    for(const item of candidates) {
      if(full(item.row)) continue;
      const used=strataCount.get(item.stratum)||0;
      if(used>least) continue;
      const utility=uncertainty?1-2*Math.abs(item.probability-0.5):item.relevance;
      const value=(1-diversity)*utility-diversity*item.similarity;
      if(used<least || value>score){best=item;score=value;least=used;}
    }
    if(!best) break;
    strataCount.set(best.stratum,least+1);
    const {row,group,matches,semantic,topic,similarity,probability}=best;
    add(row,group,{matches,retrieval:{rank:k+1,semantic,topic,similarity,probability,score,
      acquisition:uncertainty?'uncertainty':predict?'learned':'hybrid'}});
    for(const other of candidates) {
      if(!full(other.row)) other.similarity=Math.max(other.similarity,vectorDot(best.x,other.x));
    }
  }
  return {trained:Boolean(predict),...index.meta};
}

function compareDraws(baseline,hybrid) {
  const candidates=batch=>batch.rows.filter(r=>r.group!=='control');
  const a=candidates(baseline), b=candidates(hybrid);
  const describe=rows=>({ids:rows.map(r=>r.id),dates:new Set(rows.map(r=>r.date)).size,
    speakers:new Set(rows.map(r=>r.speaker).filter(Boolean)).size,
    withoutCue:rows.filter(r=>!Object.keys(r.matches||{}).length).length});
  const base=describe(a), alternative=describe(b);
  return {baseline:base,hybrid:alternative,overlap:alternative.ids.filter(id=>base.ids.includes(id)).length};
}
function ppcOverlap(methods) {
  const sets=methods.map(m=>new Set(m.ids));
  return sets.map(a=>sets.map(b=>{
    let shared=0;
    for(const id of a) if(b.has(id)) shared++;
    return {shared,union:a.size+b.size-shared};
  }));
}

// Count each unordered pair once. The first bin includes negative cosine scores.
function ppcSimilarity(rows,vectors) {
  const bins=[0,0,0,0,0];
  let count=0,closest=null;
  for(let i=0;i<rows.length;i++){
    const x=vectors.get(rows[i].id);
    if(!x)return null;
    for(let j=0;j<i;j++){
      const score=Math.min(1,Math.max(-1,vectorDot(x,vectors.get(rows[j].id))));
      bins[Math.max(0,Math.min(4,Math.floor(score*5)))]++;
      count++;
      if(!closest||score>closest.score) closest={score,i,j};
    }
  }
  return {bins,count,closest};
}
if(typeof module!=='undefined') module.exports={decodePpcIndex,hybridCandidates,fitRelevance,compareDraws,ppcOverlap,ppcSimilarity};
