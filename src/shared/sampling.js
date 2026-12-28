// PPC de/train. Fixed windows make the pilot reproducible, not representative.
const ppcWindows = [1200000,2900000,1400000,3100000,3300000,3500000,2000000,3700000,3900000,2300000,2400000,0];
const ppcRules = {
  indirect: /\b(?:gewisse\w*|bestimmte\w*|ausgerechnet|bekanntlich|offenbar|angeblich|wieder einmal|schon wieder|die da|unsere eigenen|wer hier|man wird doch|wir alle wissen|auf kosten|immer mehr|sogenannt\w*|solche leute|diese leute|endlich einmal|immer wieder|nach wie vor)\b/iu,
  explicit: /\b(?:flüchtling|ausländer|migrant|zuwander|asyl|vertriebene|arbeitnehmer|arbeiter|bauern|rentner|arbeitslos|frauen|männer|muslim|juden|deutsch[e]|familien|jugendliche|behinderte|bürger|ausgesiedelte)[\p{L}-]*/iu,
};
const ppcProfiles = {
  de:{name:'German',country:'DE',windows:ppcWindows, terms:[
    'angeblich, gewisse*, bekanntlich, wir alle wissen, auf kosten, sogenannte*, diese leute, immer wieder',
    'flüchtling*, ausländer*, migrant*, asyl*, arbeitnehmer*, arbeiter*, rentner*, frauen, männer, muslim*, juden, familien, jugendliche*, bürger*',
    'alle, typisch*, von natur aus, grundsätzlich, ausnahmslos, immer, niemals',
    'kein recht, ausschließ*, verbieten, dürfen nicht, bedroh*, gefahr*, belastung*, missbrauch*, schuld*',
    'gleichberechtig*, diskriminier*, vorurteil*, benachteilig*, solidarität, rassismus, menschenwürde, schützen'
  ]},
  en:{name:'English',country:'GB',windows:[0,11000000,14000000,17000000],terms:[
    'so called, supposedly, certain people, as we all know, those people, once again, at the expense of',
    'refugee*, migrant*, asylum, workers, pensioner*, women, men, muslim*, jew*, families, citizens, disabled, minority, minorities',
    'all, always, never, by nature, typical*, inherently, every single',
    'must not, exclude*, ban, threat*, burden*, abuse*, danger*, blame*, undeserving',
    'equal*, discriminat*, prejudice*, solidarity, racist*, dignity, protect*, rights'
  ]},
  it:{name:'Italian',country:'IT',windows:[500000,1000000,1500000,2000000,3000000,3500000,4000000,4500000],terms:[
    'cosiddett*, a quanto pare, certi gruppi, come tutti sappiamo, ancora una volta, a spese di',
    'rifugiat*, migranti, stranier*, lavorator*, pensionat*, donne, uomini, musulman*, ebrei, famigli*, cittadin*, disabili',
    'tutti, sempre, mai, per natura, tipic*, ogni',
    'esclud*, vieta*, minacci*, pericol*, peso, abus*, colpa, non devono',
    'uguaglianza, discriminazion*, pregiudizi*, solidarietà, razzism*, dignità, tutel*, diritti'
  ]},
  pl:{name:'Polish',country:'PL',windows:[2000000,4500000,8000000,11000000,14000000,15500000],terms:[
    'tak zwan*, rzekomo, pewne osoby, jak wszyscy wiemy, po raz kolejny, kosztem',
    'uchodź*, imigran*, cudzoziem*, pracowni*, emery*, kobiet*, mężczy*, muzułman*, żyd*, rodzin*, obywatel*, niepełnosprawn*',
    'wszyscy, wszystkie, zawsze, nigdy, z natury, typow*, każdy',
    'wyklucz*, zakaz*, zagroż*, niebezpiecz*, ciężar*, naduży*, wina, nie wolno',
    'równoś*, równouprawn*, dyskrymin*, uprzedze*, solidarnoś*, rasizm*, godnoś*, ochron*, prawa'
  ]},
  tr:{name:'Turkish',country:'TR',windows:[500000,2000000],terms:[
    'sözde, güya, bazıları, hepimizin bildiği, bir kez daha, bunlar, malum',
    'mülteci*, göçmen*, yabancı*, işçi*, emekli*, kadın*, erkek*, müslüman*, yahudi*, aile*, vatandaş*, engelli*',
    'hepsi, bütün, her zaman, asla, doğası gereği, tipik, herkes',
    'dışla*, yasak*, tehdit*, tehlike*, yük, istismar*, suç*, izin vermem*',
    'eşit*, ayrımcılık*, önyargı*, dayanışma*, ırkçılık*, onur*, koru*, haklar*'
  ]}
};
async function loadPpc(language, progress = () => {}, windows=ppcProfiles[language].windows) {
  const pool = [], profile = ppcProfiles[language];
  const segmenter = new Intl.Segmenter(language,{granularity:'sentence'});
  for (const offset of windows) {
    progress(offset);
    const url = 'https://datasets-server.huggingface.co/rows?dataset=gagan3012%2Fppc&config='+language+'&split=train&length=50&offset='+offset;
    let response;
    for (let attempt=0;attempt<3;attempt++) {
      try {
        response = await fetch(url,{signal:AbortSignal.timeout(30000)});
        if (response.ok || response.status===429 || response.status===404) break;
      } catch (error) { if (attempt===2) throw error; }
      await new Promise(resolve=>setTimeout(resolve,1000*(attempt+1)));
    }
    if (!response?.ok) throw Error('PPC request failed ('+response?.status+') at '+language+' row '+offset+'. No partial refresh applied.');
    const records=(await response.json()).rows;
    if (!records?.length) throw Error('No PPC rows at offset '+offset+'. Check the window settings.');
    for (const {row:r,row_idx,truncated_cells} of records) {
      if (r.country !== profile.country || (language==='de' && r.house !== 'Bundestag') || r.lang !== language ||
          r.granularity !== 'speech' || r.doc_type !== 'parliamentary_speech' || !r.text || !r.date || !r.id || truncated_cells?.includes('text')) continue;
      const sentences = Array.from(segmenter.segment(r.text));
      sentences.forEach(({segment,index},i) => {
        const text = segment.trim();
        if (text.length < 55 || text.length > 360 || !/[.!?][“”»"]?$/.test(text) || (language==='de' && /^(?:Herr|Frau) Präsident\w*!/i.test(text))) return;
        const start = index + segment.indexOf(text);
        pool.push({id:r.id+'@'+start, doc:r.id, source:r.source, row:row_idx, date:r.date, speaker:r.speaker||'', party:r.party||'',
          language,country:r.country,house:r.house||'',text, before:sentences[i-1]?.segment.trim().slice(-450)||'', after:sentences[i+1]?.segment.trim().slice(0,450)||''});
      });
    }
  }
  if (!pool.length) throw Error('No eligible speeches found in the requested PPC windows.');
  return pool;
}
const loadBundestag = progress=>loadPpc("de",progress);

const ppcThemes = {indirect:'Indirect language',explicit:'Group references',general:'Generalizations',exclusion:'Exclusion and blame',solidarity:'Rights and solidarity',custom:'Custom terms'};
function cuePatterns(language,terms) {
  if (!terms) return ppcRules;
  const patterns = {};
  for (const [key,value] of Object.entries(terms)) {
    const parts = value.split(',').map(term=>term.trim().normalize('NFC').toLocaleLowerCase(language)).filter(Boolean);
    if (!parts.length || !Object.hasOwn(ppcThemes,key)) continue;
    const expressions = parts.map(term=>{
      if (term.length>80 || !/^[\p{L}\p{N}’' -]+\*?$/u.test(term)) throw Error('Use words or phrases with an optional final * in '+ppcThemes[key]+'.');
      return term.replace('*','[\\p{L}\\p{M}-]*').replace(/ +/g,'\\s+');
    });
    patterns[key]=new RegExp('(?<![\\p{L}\\p{N}])(?:'+expressions.join('|')+')(?![\\p{L}\\p{N}])','u');
  }
  return patterns;
}
function eligiblePpc(pool,options){
  const {from,to,party,language="de",source="",house=""}=options;
  const seen = new Set(), decades = {};
  let matched = 0;
  const rows = pool.filter(r => {
    const year = Number(r.date.slice(0,4));
    if ((r.language && r.language!==language) || (source && r.source!==source) || (house && (r.house??(language==='de'?'Bundestag':''))!==house)) return false;
    if ((options.country && r.country!==options.country) || (options.doc_type && r.doc_type!==options.doc_type) ||
        (options.granularity && r.granularity!==options.granularity)) return false;
    const key = r.text.normalize('NFC').toLocaleLowerCase(language).replace(/[^\p{L}\d]/gu,'');
    if (!key || !(year >= from && year <= to) || (party && r.party !== party)) return false;
    matched++;
    if (seen.has(key)) return false;
    seen.add(key);
    const bucket = decades[Math.floor(year/10)*10] ??= {eligible:0,control:0,...Object.fromEntries(Object.keys(ppcThemes).map(key=>[key,0]))};
    bucket.eligible++;
    return true;
  });
  return {rows,matched,decades};
}
function samplePpc(pool, options, index=null, runtime={}) {
  const {from,to,party,seed,controls,limit,perSpeech=1} = options;
  const {language='de',terms,strata='decade',source='',house='',perSpeaker=0}=options;
  const method=options.method;
  const research=['ordered','adaptive','qmac'].includes(method)
    ? (typeof module==='undefined'?ResearchSampling:require('./research.js')) : null;
  if(research&&limit&&(!index||index.meta.language!==language))throw Error('A matching embedding index is required.');
  if(method==='adaptive'&&limit){
    const hybrid=diversity=>samplePpc(pool,{...options,method:'hybrid',diversity},index,runtime);
    const initial=hybrid(0);
    const ids=initial.rows.filter(r=>r.group!=='control').map(r=>r.id);
    if(ids.length!==limit)throw Error('Not enough eligible candidates for the requested size.');
    const gate=research.decision(ids.map(id=>index.vectors.get(id)),options.vendiThreshold??2);
    const weight=options.diversity??0.35;
    if(!Number.isFinite(weight)||weight<0||weight>0.9)throw Error('Invalid MMR weight.');
    const source=gate.reranked?hybrid(weight):initial;
    const draw={...source,semanticIndex:{...source.semanticIndex}};
    draw.options={...options,perSpeech};
    Object.assign(draw.semanticIndex,{objective:method,...gate,initialIds:ids,weight:gate.reranked?weight:0});
    return draw;
  }
  if (!Object.hasOwn(ppcProfiles,language) || (!terms && language!=='de')) throw Error('Choose language-specific search rules.');
  if (!Number.isInteger(perSpeaker)||perSpeaker<0||perSpeaker>500) throw Error('Speaker limit must be 0–500.');
  const patterns = cuePatterns(language,terms);
  const groups = Object.keys(patterns);
  if (limit && !groups.length) throw Error('Enable a search category or choose a controls-only draw.');
  if (!Number.isInteger(perSpeech) || perSpeech<1 || perSpeech>500) throw Error('Choose 1–500 sentences per speech.');
  if (![from,to,controls,limit].every(Number.isInteger) || from > to || controls < 0 || limit < 0 || limit+controls < 1 || limit+controls > 500)
    throw Error('Check years and counts. Choose 1–500 samples in total.');
  let n = seed;
  if (typeof seed === 'string') {
    // Older audit files stored the text used to initialize the generator.
    n = 7;
    for (const c of seed) n = (Math.imul(n,31)+c.charCodeAt(0))>>>0;
  }
  if (!Number.isInteger(n) || n<0 || n>4294967295) throw Error('Enter a valid 32-bit random seed.');
  const random = () => (n = (Math.imul(n,1664525)+1013904223)>>>0) / 4294967296;
  // A workspace replaces its immutable pool on refresh. Keep at most one
  // filtered frame, and never share shuffle order, counts or selected rows.
  const cache=runtime.cache;
  const frameKey=cache&&JSON.stringify([language,from,to,party,source,house,options.country,options.doc_type,options.granularity,terms]);
  if(cache&&(cache.pool!==pool||cache.key!==frameKey)){
    Object.assign(cache,{pool,key:frameKey,frame:eligiblePpc(pool,options),matches:new Map(),hybrids:new Map()});
  }
  const hybridKey=cache&&method==='hybrid'&&JSON.stringify(options);
  if(hybridKey&&cache.hybrids.get(hybridKey)?.index===index)return cache.hybrids.get(hybridKey).draw;
  const {rows,matched,decades}=cache?{...cache.frame,rows:cache.frame.rows.slice(),decades:structuredClone(cache.frame.decades)}:eligiblePpc(pool,options);
  // PPC can reuse a document ID and character offset across multiple speech rows.
  const rowKey = r=>terms && r.row!=null ? language+'-'+r.row : r.doc;
  for (let i=0;i<rows.length;i++) {
    const r=rows[i];
    if (terms && r.row!=null) rows[i]={...r,id:rowKey(r)+'-'+r.id};
  }
  for (let i=rows.length-1;i>0;i--) {
    const j = Math.floor(random()*(i+1));
    [rows[i],rows[j]] = [rows[j],rows[i]];
  }
  const used = new Map(), speakers = new Map(), picked = new Set(), result = [];
  const speakerKey = r=>r.speaker?.trim().toLocaleLowerCase(language);
  const identities=new Map(rows.map(r=>[r,{doc:rowKey(r),speaker:perSpeaker?speakerKey(r):''}]));
  const full = r=>{
    const {doc,speaker}=identities.get(r);
    return picked.has(r.id) || (used.get(doc)||0)>=perSpeech || (speaker && (speakers.get(speaker)||0)>=perSpeaker);
  };
  const hits = new Map();
  const add=(r,group,extra={})=>{
    result.push({...r,group,...extra});
    picked.add(r.id);
    if (speakerKey(r)) speakers.set(speakerKey(r),(speakers.get(speakerKey(r))||0)+1);
    used.set(rowKey(r),(used.get(rowKey(r))||0)+1);
    decades[Math.floor(Number(r.date.slice(0,4))/10)*10][group] ??= 0;
    decades[Math.floor(Number(r.date.slice(0,4))/10)*10][group]++;
  };
  const take = (group,count) => {
    if (!count) return;
    const bins = new Map();
    for (const r of rows) {
      if (full(r) || (group!=='control' && group!=='random' && !hits.get(r)?.[group])) continue;
      const decade = strata==='decade' ? r.date.slice(0,3) : strata==='year' ? r.date.slice(0,4) : strata==='random' ? 'all' : r[strata]||'unknown';
      if (!bins.has(decade)) bins.set(decade,[]);
      bins.get(decade).push(r);
    }
    while (count && bins.size) {
      for (const [key,list] of bins) {
        while (list.length && full(list.at(-1))) list.pop();
        if (!list.length) { bins.delete(key); continue; }
        const r = list.pop();
        add(r,group,group==='control'?{}:{matches:hits.get(r)});
        if (!--count) {
          // Continue the same stratum rotation after the shared controls.
          if(group==='control' && options.method==='random' && limit) {
            group='random';
            count=limit;
            for(const id of [...(options.excluded||[]),...Object.keys(options.feedback||{})]) picked.add(id);
          } else return;
        }
      }
    }
  };
  if (options.method==='random' && !controls) {
    for(const id of [...(options.excluded||[]),...Object.keys(options.feedback||{})]) picked.add(id);
    take('random',limit);
  }
  else take('control',controls);
  for (const id of options.excluded||[]) picked.add(id);
  for (const id of Object.keys(options.feedback||{})) picked.add(id);
  const base = result.length;
  const availability = Object.fromEntries(groups.map(group=>[group,0]));
  if (limit) for (const r of rows) {
    if (full(r) && options.method!=='random') continue;
    let values=cache?.matches.get(r.text);
    if(!values){
      values={};
      const text = terms ? r.text.normalize('NFC').toLocaleLowerCase(language) : r.text;
      for (const group of groups) {
        const match = text.match(patterns[group]);
        if (match) values[group]=match[0];
      }
      cache?.matches.set(r.text,values);
    }
    for(const group in values) availability[group]++;
    if (Object.keys(values).length) hits.set(r,values);
  }
  const quota = Object.fromEntries(groups.map((group,i)=>[group, Math.floor(limit/groups.length)+Number(i<limit%groups.length)]));
  let semanticIndex;
  if (limit&&['ordered','qmac'].includes(method)){
    const available=rows.filter(r=>!full(r));
    if(available.length<limit)throw Error('Not enough eligible candidates for the requested size.');
    const cfg=options.qmac||{};
    const scores=method==='qmac'&&cfg.scoreJSON?JSON.parse(cfg.scoreJSON):cfg.scores;
    if(method==='qmac'&&(cfg.scoreJSON||cfg.scores!==undefined)&&
       (!scores||typeof scores!=='object'||Array.isArray(scores)))throw Error('Supply a JSON object keyed by candidate ID.');
    const items=available.map(row=>{
      const {doc,speaker}=identities.get(row);
      const x=index.vectors.get(row.id);
      if(!x)throw Error('Missing cached embedding.');
      const stratum=strata==='random'?'all':strata==='decade'?row.date.slice(0,3):strata==='year'?row.date.slice(0,4):row[strata]||'unknown';
      // PPC text-only task: reward useful context, readable text and topical fit.
      const quality=method!=='qmac'?0:scores?scores[row.id]:
        .4*Math.max(0,...index.queries.map(q=>research.dot(q,x)))+
        .15*Number(!!row.before?.trim())+.15*Number(!!row.after?.trim())+
        .3*(row.text.match(/\p{L}/gu)||[]).length/Math.max(1,Array.from(row.text).length);
      if(!Number.isFinite(quality)||quality<0)throw Error('Missing or invalid text quality for '+row.id);
      return {id:row.id,x,doc,speaker,stratum,docCap:perSpeech-(used.get(doc)||0),
        speakerCap:speaker?perSpeaker-(speakers.get(speaker)||0):limit,quality};
    });
    const problem={method,items,k:limit,components:options.components??0,opts:{...cfg,seed:options.seed}};
    if(runtime.prepare)return problem;
    const answer=runtime.solve?runtime.solve(problem):research.solve(problem,runtime.report);
    if(answer.picks.length!==limit)throw Error('Incomplete optimizer result.');
    for(const [rank,{i,...info}] of answer.picks.entries()){
      const row=available[i];
      if(!row||full(row)||!Number.isFinite(info.score))throw Error('Invalid or repeated optimizer result.');
      add(row,method,{matches:hits.get(row)||{},retrieval:{rank:rank+1,objective:method,acquisition:method,...info}});
    }
    semanticIndex={...index.meta,objective:method,...answer.audit,
      ...(method==='qmac'?{qualitySource:scores?'supplied':'ppc-text-v1'}:{})};
  } else if (options.method==='random') {
    const byId=new Map([...hits].map(([row,matches])=>[row.id,matches]));
    for(const row of result) if(row.group==='random') row.matches=byId.get(row.id)||{};
  } else if (limit && ['hybrid','coverage','dpp'].includes(options.method)) {
    if (!index || index.meta.language!==language) throw Error('Build the local semantic index for this language first.');
    const retrieve=typeof module==='undefined'?hybridCandidates:require('./hybrid.js').hybridCandidates;
    semanticIndex=retrieve({rows,hits,full,options,index,add,identities});
  } else {
    for(const group of groups) take(group,quota[group]);
    for(const group of groups) take(group,limit-(result.length-base));
  }
  const draw={version:4,semanticIndex,availability,quota,options:{...options,perSpeech},matched,eligible:rows.length,decades,speeches:used.size,rows:result};
  if(hybridKey){
    if(cache.hybrids.size>=4)cache.hybrids.clear();
    cache.hybrids.set(hybridKey,{index,draw});
  }
  return draw;
}

function rankedPpc(batch,review,keep) {
  if (review?.language && batch.options && review.language!==(batch.options.language||'de')) throw Error('The review language differs from this batch.');
  const targets = batch.rows.filter(r=>r.group!=='control');
  if (!review || typeof review.model !== 'string' || !Array.isArray(review.results) || review.results.length !== targets.length)
    throw Error('Expected one model review per targeted candidate.');
  const byId = new Map(review.results.map(r=>[r.id,r]));
  return targets.map(r=>{
    const rating = byId.get(r.id);
    if (!rating || !['evidence','context','utility'].every(k=>Number.isInteger(rating[k]) && rating[k]>=0 && rating[k]<=4)
      || typeof rating.reason!=='string' || typeof rating.accept!=='boolean') throw Error('Missing or invalid rating for '+r.id);
    const score = rating.evidence + rating.context + rating.utility;
    return {...r,rating,score,qualified:rating.accept && Math.min(rating.evidence,rating.context,rating.utility)>=2 && score>=9};
  }).sort((a,b)=>Number(b.qualified)-Number(a.qualified)||b.score-a.score)
    .map((r,i)=>({...r,chosen:r.qualified && i<keep}));
}
if (typeof module !== 'undefined') module.exports = {loadBundestag,loadPpc,ppcProfiles,eligiblePpc,samplePpc,rankedPpc,cuePatterns};
