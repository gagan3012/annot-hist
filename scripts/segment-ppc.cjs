// Input order is the seeded priority order within one immutable parquet file.
const {language,seed,budget,records,cap=1}=JSON.parse(require('node:fs').readFileSync(0,'utf8'));
const segmenter=new Intl.Segmenter(language,{granularity:'sentence'});
const out=[];
for(const r of records) {
  if(out.length>=budget) break;
  const parts=Array.from(segmenter.segment(r.text),({segment,index})=>({text:segment.trim(),index:index+segment.length-segment.trimStart().length}));
  const options=[];
  parts.forEach(({text},i)=>{
    if(text.length>=55 && text.length<=360 && /[.!?][“”»"]?$/.test(text) &&
      !(language==='de' && /^(?:Herr|Frau) Präsident\w*!/i.test(text))) options.push(i);
  });
  if (!options.length) continue;
  const pick=require('node:crypto').createHash('sha256').update(seed+'/'+r.row).digest().readUInt32BE();
  for(let j=0;j<cap && options.length && out.length<budget;j++) {
  const i=options.splice((pick+j)%options.length,1)[0], {text,index}=parts[i];
  const doc=r.id||r.shard+'-'+r.row;
  out.push({id:doc+'@'+index,doc,text,before:parts[i-1]?.text.slice(-450)||'',after:parts[i+1]?.text.slice(0,450)||'',
    language,source:r.source,date:r.date,speaker:r.speaker||'',party:r.party||'',country:r.country||'',house:r.house||'',
    row:r.row,shard:r.shard,doc_type:r.doc_type,granularity:r.granularity,eligibleSentences:options.length+1+j});
  }
}
process.stdout.write(JSON.stringify(out));
