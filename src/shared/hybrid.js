// Normalized, per-vector int8 MiniLM embeddings in the exact order of the cached PPC pool.
function vectorDot(x,y) {
  if(x.buffer && x.buffer===y.buffer && x.buffer.ppcDot && x.length===384 && y.length===384)
    return x.buffer.ppcDot(x.byteOffset,y.byteOffset);
  let sum=0;
  for(let i=0,n=x.length;i<n;i++) sum+=x[i]*y[i];
  return sum;
}
function embeddingBuffer(count){
  // wat2wasm src/shared/dot.wat -o dist/dot.wasm, then base64-encode.
  // Float64 products and sums in input order match the JS reference exactly.
  const code='AGFzbQEAAAABBwFgAn9/AXwCDwEDZW52Bm1lbW9yeQIAAQMCAQAHBwEDZG90AAAKNAEyAgF/AXwDQCADIAAgAmoqAgC7IAEgAmoqAgC7oqAhAyACQQRqIQIgAkGADEkNAAsgAws=';
  try{
    const memory=new WebAssembly.Memory({initial:Math.ceil(count*1536/65536)});
    const module=new WebAssembly.Module(Uint8Array.from(atob(code),c=>c.charCodeAt(0)));
    const {dot}=new WebAssembly.Instance(module,{env:{memory}}).exports;
    Object.defineProperty(memory.buffer,'ppcDot',{value:dot});
    return memory.buffer;
  }catch{return new ArrayBuffer(count*1536);}
}
function decodePpcIndex(record,pool,language) {
  let bytes;
  if(Uint8Array.fromBase64)bytes=new Int8Array(Uint8Array.fromBase64(record.vectors).buffer);
  else{
    const raw=atob(record.vectors);
    bytes=new Int8Array(raw.length);
    for(let i=0;i<raw.length;i++) bytes[i]=raw.charCodeAt(i);
  }
  if(bytes.length!==(pool.length+record.queries.length)*384) throw Error('PPC index size mismatch. Rebuild the semantic index.');
  const vectors=new Map();
  const buffer=embeddingBuffer(pool.length+record.queries.length);
  const vectorAt=i=>{
    const x=bytes.subarray(i*384,(i+1)*384);
    let square=0;
    for(let j=0;j<384;j++) square+=x[j]*x[j];
    const norm=Math.sqrt(square)||1, out=new Float32Array(buffer,i*1536,384);
    for(let j=0;j<384;j++) out[j]=x[j]/norm;
    return out;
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

// PPC adaptation of MaxHerding. Estimate the expectation on a fixed subset
// of the seeded permutation, while allowing every eligible row to win.
function coverageObjective(items) {
  const anchors=items.slice(0,128);
  const covered=new Float32Array(anchors.length);
  for(const item of items){
    item.affinity=new Float32Array(anchors.length);
    for(let j=0;j<anchors.length;j++)
      item.affinity[j]=Math.max(0,Math.min(1,vectorDot(anchors[j].x,item.x)));
  }
  return {
    audit:{anchors:anchors.map(a=>a.row.id),kernel:'positive cosine'},
    score(item){
      let gain=0;
      for(let j=0;j<covered.length;j++) gain+=Math.max(0,item.affinity[j]-covered[j]);
      return gain/covered.length;
    },
    update(best){
      for(let j=0;j<covered.length;j++) covered[j]=Math.max(covered[j],best.affinity[j]);
    }
  };
}

// Incremental Cholesky on the similarity matrix. Quality weights factor
// out of the determinant, so only the diagonal log gain needs the utility.
function dppObjective(items,limit) {
  const ridge=0.01;
  for(const item of items){
    item.factor=new Float64Array(Math.min(limit,items.length));
    item.residual=vectorDot(item.x,item.x)+ridge;
  }
  return {
    audit:{kernel:'cosine',ridge,quality:'exp(utility)'},
    score:(item,utility)=>2*utility+Math.log(item.residual),
    update(best,k){
      const diagonal=Math.sqrt(best.residual);
      for(const item of items){
        if(item.removed)continue;
        let cross=vectorDot(item.x,best.x);
        for(let j=0;j<k;j++) cross-=item.factor[j]*best.factor[j];
        const entry=item.factor[k]=cross/diagonal;
        item.residual=Math.max(ridge,item.residual-entry*entry);
      }
    }
  };
}

function hybridCandidates({rows,hits,full,options,index,add,identities}) {
  const {vectors,queries}=index;
  const {limit,terms,strata='decade',diversity=0.35,feedback={}}=options;
  const predict=options.method==='coverage'?null:fitRelevance(vectors,feedback);
  const themes=['indirect','explicit','general','exclusion','solidarity'];
  const enabled=themes.map((name,i)=>terms[name]?.trim()?i:-1).filter(i=>i>=0);
  if (!enabled.length) throw Error('Enable at least one semantic category. Custom terms add lexical matches.');
  const candidates=[],docs=new Map(),speakers=new Map(),bins=new Map();
  function register(map,key,item){
    if(!map.has(key))map.set(key,[]);
    map.get(key).push(item);
  }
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
    if(!bins.has(stratum))bins.set(stratum,{count:0});
    const identity=identities?.get(row);
    const item={row,x,matches,semantic,topic,group,bin:bins.get(stratum),probability,identity,removed:false,
      relevance:predict?0.45*relevance+0.55*probability:relevance,similarity:0};
    candidates.push(item);
    if(identity){
      register(docs,identity.doc,item);
      if(identity.speaker)register(speakers,identity.speaker,item);
    }
  }
  const objective=options.method==='coverage'?coverageObjective(candidates)
    :options.method==='dpp'?dppObjective(candidates,limit):null;
  // Apply the same stratum rotation, caps, and seeded tie order to all objectives.
  const chosen=[];
  for(let k=0;k<limit;k++) {
    let best,score=-Infinity,least=Infinity;
    const uncertainty=Boolean(predict && k%4===3);
    for(const item of candidates) {
      if(item.removed) continue;
      const used=item.bin.count;
      if(used>least) continue;
      const utility=uncertainty?1-2*Math.abs(item.probability-0.5):item.relevance;
      const value=objective?objective.score(item,utility):(1-diversity)*utility-diversity*item.similarity;
      if(used<least || value>score){best=item;score=value;least=used;}
    }
    if(!best) break;
    best.bin.count++;
    // With zero MMR weight, similarity is needed only for the audit of the winner.
    if(!objective&&!diversity) for(const x of chosen)
      best.similarity=Math.max(best.similarity,vectorDot(x,best.x));
    chosen.push(best.x);
    const {row,group,matches,semantic,topic,similarity,probability}=best;
    add(row,group,{matches,retrieval:{rank:k+1,semantic,topic,similarity,probability,score,
      ...(objective?{objective:options.method,relevance:best.relevance}:{}),
      acquisition:uncertainty?'uncertainty':predict?'learned':options.method}});
    if(k+1===limit)break;
    // Only rows sharing a newly selected record or speaker can reach a cap.
    if(best.identity){
      for(const other of docs.get(best.identity.doc))if(full(other.row))other.removed=true;
      if(best.identity.speaker)for(const other of speakers.get(best.identity.speaker))if(full(other.row))other.removed=true;
    }else for(const other of candidates)other.removed=full(other.row);
    if(objective) objective.update(best,k);
    else if(diversity) for(const other of candidates) {
      if(!other.removed) other.similarity=Math.max(other.similarity,vectorDot(best.x,other.x));
    }
  }
  return {trained:Boolean(predict),...index.meta,...(objective?{objective:options.method,...objective.audit}:{})};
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
