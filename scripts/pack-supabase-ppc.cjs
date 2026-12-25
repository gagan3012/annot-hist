// Produce private, precomputed vector snapshots for the hosted organizer.
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {gzipSync} = require('node:zlib');
const {decodePpcIndex} = require('../src/shared/hybrid.js');
const {ppcProfiles} = require('../src/shared/sampling.js');

function pack(root,language,expanded=false) {
  if(!Object.hasOwn(ppcProfiles,language)) throw Error('Unknown PPC language');
  const raw=fs.readFileSync(path.join(root,'ppc-'+language+'.json'));
  const {pool,language:config,revision,rows,shards,seed,budget}=JSON.parse(raw);
  if(expanded && shards.reduce((n,s)=>n+s.drawn,0)!==pool.length) throw Error('Invalid PPC pool');
  const index=JSON.parse(fs.readFileSync(path.join(root,'index-'+language+'.json')));
  if(config!==language || !pool.length || pool.some(r=>r.language!==language) ||
      index.digest!==createHash('sha256').update(raw).digest('hex')) throw Error('Invalid PPC snapshot for '+language);
  const decoded=decodePpcIndex(index,pool,language);
  if(decoded.vectors.size!==pool.length || decoded.queries.length!==5) throw Error('Invalid vector mapping');
  const frame={language,revision,rows,shards:shards.length,seed,budget};
  if(expanded) Object.assign(frame,{expanded:true,digest:index.digest});
  const blob=gzipSync(JSON.stringify({pool,index,frame}));
  return {blob,sha:createHash('sha256').update(blob).digest('hex'),count:pool.length};
}

if(require.main===module) {
  const expanded=process.argv.includes('--expanded');
  const table=expanded?'ppc_pools':'ppc_indexes';
  const root=path.resolve('dist/full-ppc',process.env.PPC_DRAW||(expanded?'draw-2027-10000':'draw-2027-2000'));
  const out=path.resolve('dist/supabase-ppc');
  fs.mkdirSync(out,{recursive:true});
  const statements=Object.keys(ppcProfiles).map(language=>{
    const {blob,sha,count}=pack(root,language,expanded);
    console.log(language,count,blob.length);
    return `insert into histobias.${table}(language, digest, payload)
values ('${language}', '${sha}', decode('${blob.toString('base64')}','base64'))
on conflict (language) do update set digest=excluded.digest,payload=excluded.payload
where histobias.${table}.digest<>excluded.digest;`;
  });
  fs.writeFileSync(path.join(out,expanded?'pools.sql':'indexes.sql'),'begin;\n'+statements.join('\n')+'\ncommit;\n');
}
module.exports={pack};
