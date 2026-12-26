const fs = require('node:fs');
const http = require('node:http');
const {rankedPpc} = require('../src/shared/sampling.js');
const model = process.env.PPC_MODEL || 'gpt-5.5';
const {instructions,schema}=require('../supabase/functions/ppc-review/rubric.mjs');
async function rankBatch(batch,request=fetch) {
  const rows = batch.rows.filter(r=>r.group!=='control').map(({id,date,before,text,after})=>({id,date,before,text,after}));
  if (!rows.length || rows.length>500 || new Set(rows.map(r=>r.id)).size!==rows.length) throw Error('Choose 1–500 unique targeted samples.');
  if (request===fetch && !process.env.OPENAI_API_KEY) throw Error('Set OPENAI_API_KEY before starting the sampling server.');
  const language = batch.options?.language || 'de';
  const profile = require('../src/shared/sampling.js').ppcProfiles[language];
  const prompt = instructions.replace('German Bundestag',profile.name+' PPC historical discourse').replace('German texts','texts')+
    ' Consider local usage at the supplied date. Include generalizations, inclusion, exclusion, blame, solidarity, competing interpretations and counterexamples. Do not assume that bias or an insinuation must be present.';
  const review = {model,prompt,language,createdAt:new Date().toISOString(),results:[]};
  for(let i=0;i<rows.length;i+=10) {
    const slice = rows.slice(i,i+10);
    const response = await request('https://api.openai.com/v1/responses',{
      method:'POST',signal:AbortSignal.timeout(180000),
      headers:{Authorization:'Bearer '+process.env.OPENAI_API_KEY,'Content-Type':'application/json'},
      body:JSON.stringify({model,store:false,instructions:prompt,input:JSON.stringify(slice),
        text:{format:{type:'json_schema',name:'ppc_selection',strict:true,schema}}})
    });
    if(!response.ok) throw Error('OpenAI returned '+response.status+' at candidate '+(i+1)+'. Check the model, API key and quota.');
    const output = await response.json();
    const message = output.output.flatMap(o=>o.content||[]).find(o=>o.type==='output_text');
    if (!message || output.status!=='completed') throw Error('Incomplete model response. No selection applied.');
    const part = JSON.parse(message.text);
    rankedPpc({rows:slice},{model,results:part.results},slice.length);
    review.results.push(...part.results);
    review.model = output.model || model;
  }
  return review;
}
module.exports = {rankBatch};

async function corpusDraw(request) {
  const language=request.language;
  if(!['de','en','it','pl','tr'].includes(language)) throw Error('Unknown PPC language.');
  const python=process.platform==='win32'?'dist/semantic-venv/Scripts/python.exe':'dist/semantic-venv/bin/python';
  const dir=await new Promise((resolve,reject)=>{
    const child=require('node:child_process').spawn(python,['scripts/scan-ppc.py','--request'],{windowsHide:true});
    let out='',err='';
    child.on('error',reject);
    child.stdout.on('data',data=>out+=data);
    child.stderr.on('data',data=>err=(err+data).slice(-2000));
    child.stdin.on('error',reject);
    child.on('close',code=>{
      if(code!==0 || !/^query-[a-f0-9]{64}$/.test(out.trim())) return reject(Error(err.trim().split('\n').at(-1)||'Corpus scan failed.'));
      resolve('dist/full-ppc/'+out.trim());
    });
    child.stdin.end(JSON.stringify(request));
  });
  const {pool,revision,rows,shards,seed,budget}=JSON.parse(fs.readFileSync(dir+'/ppc-'+language+'.json'));
  const index=JSON.parse(fs.readFileSync(dir+'/index-'+language+'.json'));
  return {pool,index,frame:{language,revision,rows,shards:shards.length,seed,budget,request}};
}

function serve() {
  const host = '127.0.0.1:4179';
  const origin = 'http://'+host;
  let busy=false;
  http.createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Frame-Options','DENY');
    if(req.headers.host!==host) return res.writeHead(403).end();
    if(['/','/setup_data','/setup_data/'].includes(req.url) && req.method==='GET') {
      const html = fs.readFileSync('index.html','utf8').replace('<head>','<head><meta name="local-review" content="true">');
      return res.writeHead(200,{'Content-Type':'text/html;charset=utf-8'}).end(html);
    }
    if(!['/rank','/draw','/sample'].includes(req.url)||req.method!=='POST'||req.headers.origin!==origin||req.headers['content-type']!=='application/json')
      return res.writeHead(403).end();
    res.setHeader('Content-Type','application/json');
    if(busy) return res.writeHead(409).end(JSON.stringify({error:'Another review is running.'}));
    busy=true;
    try {
      let body='';
      req.setEncoding('utf8');
      for await (const chunk of req) {
        body+=chunk;
        if(body.length>1500000) throw Error('Batch too large.');
      }
      const request=JSON.parse(body);
      if(req.url==='/sample')return res.end(JSON.stringify(await require('./research-api.cjs').sampleAsync(request)));
      res.end(JSON.stringify(req.url==='/draw'?await corpusDraw(request):await rankBatch(request)));
    } catch(e) {res.writeHead(400).end(JSON.stringify({error:e.message}));}
    finally {busy=false;}
  }).listen(4179,'127.0.0.1',()=>console.log(origin+' · '+model+' · '+(process.env.OPENAI_API_KEY?'API configured':'Missing OPENAI_API_KEY')));
}
if(require.main===module) {
  if(process.argv[2]==='--serve') serve();
  else rankBatch(JSON.parse(fs.readFileSync(process.argv[2]||'batch.json','utf8'))).then(review=>{
    fs.writeFileSync(process.argv[3]||'review.json',JSON.stringify(review,null,2),{flag:'wx'});
  }).catch(e=>{console.error(e.message);process.exitCode=1;});
}
