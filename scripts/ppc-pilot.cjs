const fs = require('node:fs');
const {loadPpc,ppcProfiles} = require('../src/shared/sampling.js');
async function cache(language) {
  if (!Object.hasOwn(ppcProfiles,language)) throw Error('Choose de, en, it, pl, tr or all.');
  const windows=ppcProfiles[language].windows;
  const pool=await loadPpc(language,offset=>console.log(language,offset));
  fs.mkdirSync('dist',{recursive:true});
  const path=language==='de'?'dist/bundestag.json':'dist/ppc-'+language+'.json';
  fs.writeFileSync(path,JSON.stringify(language==='de'?pool:{windows,pool}));
  console.log(pool.length,'eligible sentences in',path);
}
async function main(language='de') {
  for (const code of language==='all'?Object.keys(ppcProfiles):[language]) await cache(code);
}
main(process.argv[2]).catch(error=>{console.error(error.message);process.exitCode=1;});
