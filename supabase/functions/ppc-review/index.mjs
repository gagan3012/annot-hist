import {instructions,schema} from './rubric.mjs';

const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, apikey, x-client-info, content-type','Access-Control-Allow-Methods':'POST, OPTIONS'};
const reply=(data,status=200)=>Response.json(data,{status,headers:cors});
const languages={de:'German',en:'English',it:'Italian',pl:'Polish',tr:'Turkish'};

export async function handle(req,env,send=fetch){
  if(req.method==='OPTIONS') return new Response('ok',{headers:cors});
  const auth=req.headers.get('Authorization');
  if(req.method!=='POST'||!auth?.startsWith('Bearer ')) return reply({error:'Sign in as an organizer.'},401);
  let input;
  try { input=await req.json(); } catch { return reply({error:'Invalid request.'},400); }
  const {language,rows}=input||{};
  if(!Object.hasOwn(languages,language)||!Array.isArray(rows)||!rows.length||rows.length>10||
    rows.some(r=>!r||!r.id||!r.text||!['id','text','before','after','date'].every(k=>typeof r[k]==='string'&&r[k].length<=1000))||
    new Set(rows.map(r=>r.id)).size!==rows.length) return reply({error:'Invalid candidates.'},400);
  const candidates=rows.map(({id,date,text,before,after})=>({id,date,text,before,after}));
  const model=env('PPC_MODEL')||'gpt-5.5';
  const prompt=instructions.replace('German Bundestag',languages[language]+' PPC historical discourse')
    .replace('German texts','texts')+' Consider local usage at the supplied date, including exclusion, blame, solidarity and counterexamples.';
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([model,prompt,schema,candidates])));
  const fingerprint=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
  async function cache(review){
    const result=await send(env('SUPABASE_URL')+'/rest/v1/rpc/histo_api',{
      method:'POST',headers:{Authorization:auth,apikey:env('SUPABASE_ANON_KEY'),'Content-Type':'application/json'},
      body:JSON.stringify({op:'ppc_review',args:{fingerprint,review}})
    });
    if(!result.ok) throw Error('storage');
    return (await result.json()).review;
  }
  // The database checks the caller's JWT and organizer allowlist before any paid call.
  let saved;
  try {saved=await cache();}catch{return reply({error:'Organizer access or review storage unavailable.'},403);}
  if(saved) return reply({...saved,cached:true});
  const key=env('OPENAI_API_KEY');
  if(!key) return reply({error:'AI review is not configured yet. Manual selection is available.'},503);
  let review;
  try {
    const res=await send('https://api.openai.com/v1/responses',{
      method:'POST',signal:AbortSignal.timeout(100000),
      headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
      body:JSON.stringify({model,store:false,instructions:prompt,input:JSON.stringify(candidates),
        text:{format:{type:'json_schema',name:'ppc_selection',strict:true,schema}}})
    });
    if(!res.ok) return reply({error:'Model request failed ('+res.status+'). Check the configured model and quota.'},502);
    const output=await res.json();
    const {results}=JSON.parse(output.output.flatMap(o=>o.content||[]).find(o=>o.type==='output_text').text);
    if(output.status!=='completed'||results.length!==rows.length||
      !rows.every(row=>results.some(r=>r.id===row.id&&typeof r.accept==='boolean'&&typeof r.reason==='string'&&
        ['context','utility','evidence'].every(k=>Number.isInteger(r[k])&&r[k]>=0&&r[k]<=4)))) throw Error();
    review={model:output.model||model,language,prompt,createdAt:new Date().toISOString(),results};
  }catch{return reply({error:'Model review timed out or returned incomplete scores.'},502);}
  try {return reply(await cache(review));}catch{return reply({error:'Ratings could not be saved. The model call may have incurred charges.'},503);}
}
if(import.meta.main) Deno.serve(req=>handle(req,k=>Deno.env.get(k)));
