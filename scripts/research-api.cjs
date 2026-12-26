const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {spawnSync}=require('node:child_process');
const {Worker,isMainThread,parentPort,workerData}=require('node:worker_threads');
const {samplePpc,ppcProfiles}=require('../src/shared/sampling.js');
const {decodePpcIndex}=require('../src/shared/hybrid.js');
const research=require('../src/shared/research.js');

function tensorSolve(problem){
  const {items,k,opts}=problem;
  const cfg=research.qmacConfig(opts);
  const trials=opts.trials??0;
  if(!Number.isInteger(trials)||trials<0||trials>128)throw Error('Choose 0 to 128 Optuna trials.');
  if(!['cpu','cuda'].includes(opts.engine))throw Error('Choose CPU or CUDA.');
  if(k===items.length)return research.solve(problem);
  const data=Buffer.concat(items.map(({x})=>Buffer.from(x.buffer,x.byteOffset,x.byteLength)));
  const input=JSON.stringify({items:items.map(({x,...item})=>item),vectors:data.toString('base64'),k,cfg,device:opts.engine,trials});
  const python=process.env.QMAC_PYTHON||path.resolve('dist/qmac-venv',process.platform==='win32'?'Scripts/python.exe':'bin/python');
  const proc=spawnSync(python,[path.join(__dirname,'qmac.py')],{input,encoding:'utf8',windowsHide:true,maxBuffer:4*1024*1024});
  if(proc.error||proc.status!==0)throw Error(proc.error?.message||proc.stderr.trim().split('\n').at(-1)||'QMAC tensor engine failed');
  return JSON.parse(proc.stdout);
}

function sampleCached({mode,options,digest}){
  const {language,method}=options;
  if(!Object.hasOwn(ppcProfiles,language)||!['expanded','indexed'].includes(mode)||
     !['ordered','adaptive','qmac','random','baseline','hybrid','plain','coverage','dpp'].includes(method))throw Error('Invalid sampling request.');
  const root=path.resolve('dist/full-ppc',mode==='expanded'?'draw-2027-10000':'draw-2027-2000');
  const raw=fs.readFileSync(path.join(root,'ppc-'+language+'.json'));
  const {pool}=JSON.parse(raw);
  const record=JSON.parse(fs.readFileSync(path.join(root,'index-'+language+'.json')));
  if(record.digest!==createHash('sha256').update(raw).digest('hex')||digest&&digest!==record.digest)throw Error('Index digest mismatch.');
  const index=decodePpcIndex(record,pool,language);
  const runtime={};
  let solution;
  if(method==='qmac'||method==='ordered')runtime.solve=problem=>{
    solution=method==='qmac'&&options.qmac?.engine&&options.qmac.engine!=='js'?tensorSolve(problem):research.solve(problem);
    return solution;
  };
  const config=method==='plain'?{...options,method:'hybrid',diversity:0}:options;
  const batch=samplePpc(pool,config,index,runtime);
  return {batch,solution};
}
function sampleAsync(request){
  return new Promise((resolve,reject)=>{
    const worker=new Worker(__filename,{workerData:request});
    worker.once('message',resolve);
    worker.once('error',reject);
    worker.once('exit',code=>{if(code)reject(Error('Sampling worker exited with code '+code));});
  });
}
if(!isMainThread)parentPort.postMessage(sampleCached(workerData));
module.exports={sampleAsync,sampleCached,tensorSolve};
