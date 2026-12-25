import test from 'node:test';
import assert from 'node:assert/strict';
import {handle} from '../supabase/functions/ppc-review/index.mjs';

const row={id:'a',date:'1980',text:'Sentence',before:'',after:'',party:'ignored'};
function request(rows=[row]){
  return new Request('https://example.org',{method:'POST',headers:{Authorization:'Bearer session'},body:JSON.stringify({language:'de',rows})});
}
test('hosted review requires access before paid work and handles absent secrets',async()=>{
  const denied=await handle(request(),()=>'',async()=>new Response('',{status:403}));
  assert.equal(denied.status,403);
  const unavailable=await handle(request(),()=>'',async()=>Response.json({review:null}));
  assert.equal(unavailable.status,503);
});
test('hosted review validates output, minimizes model input and reuses stored ratings',async()=>{
  const cache=new Map();
  let calls=0;
  const send=async(url,{body})=>{
    const {args,input}=JSON.parse(body);
    if(args){
      if(args.review)cache.set(args.fingerprint,args.review);
      return Response.json({review:cache.get(args.fingerprint)||null});
    }
    calls++;
    assert.equal(JSON.parse(input)[0].party,undefined);
    const results=[{id:'a',accept:true,reason:'evidence',context:4,utility:3,evidence:3}];
    return Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({results})}]}]});
  };
  const review=async rows=>(await handle(request(rows),k=>k,send)).json();
  assert.equal((await review()).results.length,1);
  assert.equal((await review()).cached,true);
  assert.equal(calls,1);
  await review([{...row,before:'Changed'}]);
  assert.equal(calls,2);
  assert.equal(cache.size,2);
});
