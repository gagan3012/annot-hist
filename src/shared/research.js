// Shared by the browser worker and the Node sampling API. No text leaves the browser by default.
const ResearchSampling=(()=>{
const workerSource=typeof document==='undefined'?'':document.currentScript.textContent;
const algebra=typeof module==='undefined'?globalThis.mlMatrix:require('ml-matrix');
const {Matrix,EigenvalueDecomposition}=algebra;
const presets={
  'OpenHermes-10':[6.8755e-4,14.1393,4.1548e-7],
  'OpenHermes-20':[3.9690e-3,16.5022,4.0876e-4],
  'OpenHermes-30':[2.3940e-3,82.6297,9.7213e-4],
  'SmallThoughts-10':[4.2200e-4,5.9691,1.9048e-6],
  'SmallThoughts-20':[3.9684e-3,16.8139,2.7250e-4],
  'SmallThoughts-30':[3.7824e-3,24.4853,2.3954e-7]
};
function integer(n,min,max,name){
  if(!Number.isInteger(n)||n<min||n>max)throw Error(name+' must be an integer from '+min+' to '+max+'.');
  return n;
}
function dot(x,y){
  let z=0;
  for(let i=0;i<x.length;i++)z+=x[i]*y[i];
  return z;
}
function center(vectors,normalize){
  const mean=new Float64Array(vectors[0].length);
  for(const v of vectors)for(let j=0;j<v.length;j++)mean[j]+=v[j]/vectors.length;
  return vectors.map(v=>{
    const x=Float64Array.from(v,(a,j)=>a-mean[j]);
    if(normalize){
      const norm=Math.sqrt(dot(x,x))+1e-8;
      for(let j=0;j<x.length;j++)x[j]/=norm;
    }
    return x;
  });
}
function vendi(vectors){
  if(!vectors.length)throw Error('No hybrid candidates to measure.');
  const n=vectors.length,gram=Matrix.zeros(n,n);
  const norms=vectors.map(v=>Math.sqrt(dot(v,v)));
  if(norms.some(x=>!x))throw Error('Vendi requires nonzero embeddings.');
  for(let i=0;i<n;i++)for(let j=0;j<=i;j++){
    const k=dot(vectors[i],vectors[j])/(norms[i]*norms[j]*n);
    gram.set(i,j,k);gram.set(j,i,k);
  }
  const values=new EigenvalueDecomposition(gram,{assumeSymmetric:true}).realEigenvalues.map(x=>Math.max(0,x));
  const trace=values.reduce((s,t)=>s+t,0);
  const ess=Math.exp(-values.reduce((s,t)=>t?s+t/trace*Math.log(t/trace):s,0));
  return Math.abs(ess-Math.round(ess))<1e-12?Math.round(ess):Math.min(n,Math.max(1,ess));
}
function decision(vectors,h){
  if(!Number.isFinite(h)||h<1)throw Error('Vendi threshold must be at least 1.');
  const ess=vendi(vectors),threshold=Math.min(h,vectors.length);
  return {ess,threshold,reranked:ess<threshold};
}
// Stateful constraint filter per draw. A fresh instance is used for each Top-K projection.
function chooser(items){
  const picked=new Set(),docs=new Map(),speakers=new Map(),used=new Map();
  const room=i=>{
    const r=items[i];
    return !picked.has(i)&&(docs.get(r.doc)||0)<r.docCap&&(!r.speaker||(speakers.get(r.speaker)||0)<r.speakerCap);
  };
  function take(i){
    const r=items[i];
    picked.add(i);
    for(const [m,k] of [[docs,r.doc],[speakers,r.speaker],[used,r.stratum]])m.set(k,(m.get(k)||0)+1);
  }
  return {room,take,count:i=>used.get(items[i].stratum)||0};
}
function top(items,order,k){
  const {room,take}=chooser(items),groups=new Map();
  for(const i of order){
    const key=items[i].stratum;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(i);
  }
  const result=[];
  while(result.length<k){
    let added=0;
    for(const [key,group] of groups){
      let pos=group.cursor||0;
      while(pos<group.length&&!room(group[pos]))pos++;
      if(pos===group.length){groups.delete(key);continue;}
      const i=group[pos];group.cursor=pos+1;
      take(i);result.push(i);added++;
      if(result.length===k)break;
    }
    if(!added)throw Error('Too few eligible candidates under these caps. Reduce the pool size or relax the limits.');
  }
  return result;
}
function ordered(items,k,components=0){
  const x=center(items.map(r=>r.x),false),d=x[0].length;
  const n=Math.min(integer(components,0,d,'Components')||Math.ceil(k/3),d,x.length);
  if(3*n<k)throw Error('Choose at least '+Math.ceil(k/3)+' principal components.');
  const m=new Matrix(x);
  const ev=new EigenvalueDecomposition(m.transpose().mmul(m),{assumeSymmetric:true});
  const axes=ev.eigenvectorMatrix.subMatrix(0,d-1,d-n,d-1).flipRows();
  // The largest absolute loading is positive, fixing the arbitrary PCA sign.
  for(let j=0;j<n;j++){
    const col=axes.getColumn(j);
    const pivot=col.reduce((a,b)=>Math.abs(b)>Math.abs(a)?b:a);
    if(pivot<0)axes.mulColumn(j,-1);
  }
  const projections=m.mmul(axes).to2DArray();
  const abs=projections.map(p=>p.reduce((s,v)=>s+Math.abs(v),0));
  const inf=projections.map(p=>Math.max(...p.map(Math.abs)));
  const {room,take,count}=chooser(items),picks=[];
  for(const part of ['positive','negative','central']){
    for(let i=0;i<n&&picks.length<k;i++){
      let best=-1,score=-Infinity,least=Infinity;
      for(let j=0;j<items.length;j++){
        if(!room(j)||count(j)>least)continue;
        const v=projections[j][i],other=abs[j]-Math.abs(v);
        const s=part==='central'?-inf[j]:(part==='positive'?v:-v)-other;
        if(count(j)<least||s>score){score=s;best=j;least=count(j);}
      }
      if(best<0)throw Error('Not enough distinct candidates under the configured limits.');
      take(best);
      picks.push({i:best,score:part==='positive'?score:-score,part,component:part==='central'?null:i+1});
    }
  }
  return {picks,audit:{components:n,eigenvalues:ev.realEigenvalues.slice(-n).reverse().map(v=>v/Math.max(1,x.length-1))}};
}
function randomSource(seed){
  let state=seed>>>0;
  const u=()=>{state=(state+0x6d2b79f5)>>>0;let z=Math.imul(state^state>>>15,1|state);z^=z+Math.imul(z^z>>>7,61|z);return ((z^z>>>14)>>>0)/4294967296;};
  return {
    shuffle(n){const a=Array.from({length:n},(_,i)=>i);
      for(let i=n-1;i>0;i--){const j=Math.floor(u()*(i+1));[a[j],a[i]]=[a[i],a[j]];}
      return a;
    },
    gaussian(){return Math.sqrt(-2*Math.log(1-u()))*Math.cos(2*Math.PI*u());}
  };
}
function qmacConfig(opts){
  const preset=opts.preset||'OpenHermes-10';
  if(!Object.hasOwn(presets,preset))throw Error('Unknown QMAC preset.');
  const [lr,quality,reg]=presets[preset];
  return {preset,lr,quality,reg,temperature:1,weightCFD:1,frequencies:1024,baselines:128,patience:128,
    steps:integer(opts.steps??1024,1,1024,'Steps'),batch:integer(opts.batch??128,1,1024,'Batch size'),
    seed:integer(opts.seed,0,4294967295,'Seed'),epsilon:1e-8};
}
function qmac(items,k,opts,report=()=>{}){
  const cfg=qmacConfig(opts),{lr,quality,reg,epsilon:eps,frequencies:M}=cfg;
  const N=items.length,rng=randomSource(cfg.seed);
  const q=items.map(r=>r.quality);
  if(q.some(x=>!Number.isFinite(x)||x<0)||!q.some(Boolean))throw Error('Supply finite nonnegative text quality scores with positive mean.');
  if(k===N)return {picks:top(items,rng.shuffle(N),k).map(i=>({i,score:1,quality:q[i]})),audit:{...cfg,all:true}};
  const x=center(items.map(r=>r.x),true),d=x[0].length;
  const sample=rng.shuffle(N).slice(0,Math.max(2,Math.floor(N*.1)));
  const distances=[];
  for(let a=0;a<sample.length;a++)for(let b=0;b<a;b++){
    let s=0;
    for(let j=0;j<d;j++)s+=(x[sample[a]][j]-x[sample[b]][j])**2;
    distances.push(Math.sqrt(s));
  }
  distances.sort((a,b)=>a-b);
  const mid=distances.length>>1,median=(distances[mid]+distances[(distances.length-1)>>1])/2;
  if(!(median>0))throw Error('Zero median distance. Choose a more varied pool.');
  const bands=[.25,.5,1,2,4].map(v=>v/median);
  const width=10*M,mean=new Float64Array(width);
  // Cache a single float32 copy of the real and imaginary features.
  const features=Array.from({length:N},()=>new Float32Array(width));
  for(let start=0;start<5*M;start+=cfg.batch){
    const waves=Array.from({length:Math.min(cfg.batch,5*M-start)},(_,t)=>{
      const sigma=bands[Math.floor((start+t)/M)];
      return Float64Array.from({length:d},()=>sigma*rng.gaussian());
    });
    for(let i=0;i<N;i++)for(let j=0;j<waves.length;j++){
      const angle=dot(x[i],waves[j]),offset=2*(start+j);
      mean[offset]+=features[i][offset]=Math.cos(angle);
      mean[offset+1]+=features[i][offset+1]=Math.sin(angle);
    }
    report('Projecting frequencies',start+waves.length,5*M);
  }
  for(let j=0;j<width;j++)mean[j]/=N;
  const diff=new Float64Array(width),bandLoss=new Float64Array(5);
  function measure(ids){
    diff.fill(0);bandLoss.fill(0);
    let qualitySum=0;
    for(const i of ids){
      const row=features[i];qualitySum+=q[i];
      for(let j=0;j<width;j++)diff[j]+=row[j];
    }
    for(let j=0;j<width;j++){
      diff[j]=diff[j]/k-mean[j];
      bandLoss[Math.floor(j/(2*M))]+=diff[j]**2/M;
    }
    return qualitySum/k;
  }
  let qrand=0;
  const baseline=new Float64Array(5);
  for(let u=0;u<cfg.baselines;u++){
    qrand+=measure(top(items,rng.shuffle(N),k))/cfg.baselines;
    for(let b=0;b<5;b++)baseline[b]+=bandLoss[b]/cfg.baselines;
  }
  const alpha=new Float64Array(N).fill(Math.log(k/(N-k)));
  const m=new Float64Array(N),v=new Float64Array(N);
  const sigmoid=a=>1/(1+Math.exp(-a));
  function select(logits){
    const scores=logits.map(sigmoid);
    return top(items,Array.from(scores.keys()).sort((i,j)=>scores[j]-scores[i]),k);
  }
  let best=Infinity,checkpoint,bestStep,steps=0,losses;
  const grad=new Float64Array(width);
  for(let step=1;step<=cfg.steps;step++){
    const ids=select(alpha),avg=measure(ids);
    let cfd=0;
    for(let b=0;b<5;b++)cfd+=(bandLoss[b]/(baseline[b]+eps)-1)/5;
    const qloss=1-avg/(qrand+eps),regularizer=reg*dot(alpha,alpha)/N;
    const loss=cfd+quality*qloss+regularizer;
    if(!Number.isFinite(loss))throw Error('Non-finite QMAC objective.');
    steps=step;
    if(loss<best){best=loss;checkpoint=alpha.slice();bestStep=step;losses={cfd,qloss,regularizer,avg};}
    if(step%8===1)report('Adam',step,cfg.steps);
    if(step-bestStep>=cfg.patience||step===cfg.steps)break;
    // Exact STE derivative: forward z is binary. Each normalized feature mean
    // differentiates to (feature_i - selected_mean) / K at that hard mask.
    let offset=0;
    for(let j=0;j<width;j++){
      grad[j]=2*diff[j]/(5*M*k*(baseline[Math.floor(j/(2*M))]+eps));
      offset+=grad[j]*(mean[j]+diff[j]);
    }
    const bc1=1-.9**step,bc2=1-.999**step;
    for(let i=0;i<N;i++){
      const s=sigmoid(alpha[i]);
      const row=features[i];
      let projected=0;
      for(let j=0;j<width;j++)projected+=row[j]*grad[j];
      const dz=projected-offset-quality*(q[i]-avg)/(k*(qrand+eps));
      const g=dz*s*(1-s)+2*reg*alpha[i]/N;
      m[i]=.9*m[i]+.1*g;v[i]=.999*v[i]+.001*g*g;
      alpha[i]-=lr*(m[i]/bc1)/(Math.sqrt(v[i]/bc2)+eps);
    }
  }
  return {picks:select(checkpoint).map(i=>({i,score:sigmoid(checkpoint[i]),quality:q[i]})),
    audit:{...cfg,engine:'js',bands,median,baseline:Array.from(baseline),qrand,steps,bestStep,best,losses}};
}
function solve({method,items,k,components,opts},report){
  integer(k,1,items.length,'Candidate count');
  if(method==='ordered')return ordered(items,k,components);
  if(method!=='qmac')throw Error('Unknown solver.');
  return qmac(items,k,opts,report);
}
return {presets,ordered,vendi,decision,top,qmac,qmacConfig,solve,dot,workerSource};
})();
if(typeof module!=='undefined')module.exports=ResearchSampling;
