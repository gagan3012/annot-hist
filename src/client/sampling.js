// One flow per distinct sentence in the active draw, plus manual additions.
function sampleFlow(rows,selected) {
  const columns=[
    r=>r.source||'Unknown',
    r=>r.group==='control'?'Control':r.addedFrom?'Added':'Candidate',
    r=>selected.has(r.id)?'Selected':'Left out'
  ];
  const colors=['#8874e5','#179985','#db8743','#4987ca','#c56894','#82909f'];
  const counts=new Map();
  for(const r of rows) counts.set(columns[0](r),(counts.get(columns[0](r))||0)+1);
  const top=[...counts].sort((a,b)=>b[1]-a[1]).slice(0,5).map(([k])=>k);
  const paths=rows.map(r=>columns.map((get,i)=>i===0&&!top.includes(get(r))?'Other sources':get(r)));
  const stages=columns.map((_,i)=>{
    const groups=new Map();
    for(const path of paths) groups.set(path[i],(groups.get(path[i])||0)+1);
    return [...groups].sort((a,b)=>i===2?b[0].localeCompare(a[0]):b[1]-a[1]);
  });
  const height=Math.max(175,stages[0].length*39);
  const unit=(height-24*Math.max(...stages.map(s=>s.length))-18)/rows.length;
  const nodes=stages.map((groups,i)=>{
    const gap=(height-rows.length*unit)/groups.length;
    let y=gap*0.8;
    return new Map(groups.map(([label,count],n)=>{
      const node={label,count,x:[0,285,570][i],y,fill:i===2?(label==='Selected'?'#179985':'#82909f'):colors[n],left:y,right:y};
      y+=count*unit+gap;
      return [label,node];
    }));
  });
  let links='',blocks='';
  for(let i=0;i<2;i++) for(const a of nodes[i].values()) for(const b of nodes[i+1].values()){
    const n=paths.filter(path=>path[i]===a.label&&path[i+1]===b.label).length;
    if(!n) continue;
    const w=n*unit,x=a.x+10,y=a.right,z=b.left,m=(x+b.x)/2;
    links+=`<path d="M${x} ${y} C${m} ${y} ${m} ${z} ${b.x} ${z} v${w} C${m} ${z+w} ${m} ${y+w} ${x} ${y+w} Z" fill="${i?b.fill:a.fill}"><title>${h(a.label)} → ${h(b.label)} · ${n}</title></path>`;
    a.right+=w;b.left+=w;
  }
  const key=nodes.map((stage,i)=>[...stage.values()].map(n=>{
    const size=n.count*unit;
    blocks+=`<rect x="${n.x}" y="${n.y}" width="10" height="${size}" fill="${n.fill}"/><text x="${n.x+5}" y="${n.y-5}" text-anchor="${['start','middle','end'][i]}">${h(n.label.replaceAll('_',' ').slice(0,22))} · ${n.count}</text>`;
    return n.label+' '+n.count;
  }).join(', ')).join('. ');
  return `<svg role="img" aria-label="${h(key)}" viewBox="0 0 580 ${height}" class="sample-flow">${links}${blocks}</svg>`;
}
function samplingGuide() {
  return `<div class="sampling-guide">
    <div><strong>Controls · random comparison</strong>
      <p>We draw these sentences first, before looking for keywords. They skip model review and start selected. A control can contain bias. Comparing it with targeted examples helps reveal what the search misses.</p></div>
    <div><strong>Candidates · review pool</strong>
      <p>Random sampling continues the seeded control draw. Keyword sampling applies lexical category quotas. Hybrid retrieval combines embedding similarity with lexical matches. MMR reranking penalizes semantic redundancy. Annotators assess bias independently.</p></div>
  </div>`;
}

function sampleOrigin(row) {
  if (row.group === 'control') return 'Random control · unscored';
  if (row.group==='random') return 'Random candidate';
  const cues=Object.values(row.matches||{}).map(word=>'“'+word+'”').join(', ');
  return 'Candidate · '+ppcThemes[row.group]+' · '+(cues||'Semantic only');
}

function isSetupData(){
  return /\/setup_data\/?$/.test(location.pathname)||location.search==='?setup_data';
}
function samplePageUrl(open){
  const url=new URL(location.href);
  url.search='';url.hash='';
  if(url.protocol==='file:') url.search=open?'?setup_data':'';
  else {
    url.pathname=url.pathname.replace(/setup_data\/?$|index\.html$/,'');
    if(open) url.pathname+='setup_data/';
  }
  return url;
}
function samplingWorkspace(forScreening=false) {
  if(!isSetupData()) window.history.pushState(null,'',samplePageUrl(true));
  const names={random:'Seeded random',baseline:'Keyword quotas',plain:'Hybrid retrieval',hybrid:'Hybrid + MMR',coverage:'Semantic coverage',dpp:'Relevance DPP',ordered:'Ordered semantic diversity',adaptive:'Adaptive diversification',qmac:'QMAC'};
  // Only the local research server offers new QMAC runs. Retain completed
  // solutions so an existing draft can still resolve picks and audit sources.
  const localResearch=!!document.querySelector('meta[name="local-review"]');
  if(!localResearch){
    if(state.samplingDraft?.solutions?.qmac?.answer) names.qmac='QMAC (saved draw)';
    else delete names.qmac;
  }
  const selectable=Object.entries(names).filter(([key])=>localResearch||key!=='qmac');
  const descriptions={
    random:'Samples without replacement from a seeded permutation, with optional stratification.',
    baseline:'Applies language-specific lexical patterns and allocates candidate quotas by category.',
    plain:'Ranks candidates by MiniLM cosine similarity and a capped bonus for lexical category matches.',
    ordered:'Principled Sampler v2 selects signed PCA extremes and low infinity-norm examples.',
    adaptive:'Vendi effective sample size determines whether hybrid retrieval needs MMR.',
    qmac:'Quality-aware multiband characteristic function matching with hard Top-K optimization.',
    coverage:'MaxHerding adaptation. Maximizes marginal semantic coverage over a seeded reference sample.',
    dpp:'Greedy determinantal point process (DPP) selection balances hybrid relevance and set-level diversity.',
    hybrid:'Combines lexical matching and MiniLM cosine similarity with Maximal Marginal Relevance (MMR) reranking.'
  };
  // A single hypothetical stratum keeps the effect of each sampling rule visible.
  const methodDiagram=key=>{
    const label=(x,y,text)=>`<text x="${x}" y="${y}" text-anchor="middle" dy=".35em">${text}</text>`;
    const box=(x,y,w,line,sub='')=>`<g><rect x="${x}" y="${y}" width="${w}" height="${sub?40:28}" rx="7"/>${label(x+w/2,y+(sub?12:14),line)}${sub?label(x+w/2,y+27,sub):''}</g>`;
    const arrow=(x,y)=>`<path d="M${x} ${y}h16m-5 -5l5 5 -5 5"/>`;
    let graphic,caption;
    if(key==='random'){
      graphic=label(30,11,'Pool')+label(113,11,'Seeded shuffle')+label(246,11,'Draw once');
      [2,0,3,1].forEach((to,i)=>{
        const y=32+i*20,end=32+to*20;
        graphic+=`<path d="M44 ${y} C100 ${y} 120 ${end} 178 ${end}"/><circle cx="30" cy="${y}" r="9"/><circle cx="188" cy="${end}" r="9"/>`+label(30,y,i+1)+label(188,end,i+1);
      });
      graphic+=arrow(204,62)+box(224,42,74,'No','repeats');
      caption='The seed sets the order. Each sentence can be picked once. If you balance by decade, the sampler takes turns drawing from each decade.';
    }else if(key==='baseline'){
      graphic=box(2,35,72,'Match','keywords')+
        '<path d="M74 55H86V21H100M86 55V89H100M196 21H210V89H196"/>'+
        box(100,7,96,'Category A')+box(100,75,96,'Category B')+
        label(148,55,'Split slots')+arrow(210,55)+box(230,35,68,'Fill','quotas');
      caption='Split the available places evenly across keyword categories. If one category runs out of matches, the others can fill its remaining places.';
    }else if(key==='plain'){
      graphic=box(2,6,116,'MiniLM cosine','× 0.80')+box(2,64,116,'Keyword bonus','up to 0.20')+
        '<path d="M118 26H137V84H118"/><circle cx="137" cy="55" r="12"/>'+label(137,55,'+')+
        arrow(149,55)+box(169,35,72,'Relevance','score')+arrow(243,55)+box(263,41,36,'Pick');
      caption='A sentence scores higher when its meaning is close to a search topic. Matching keywords add a bonus. The highest score wins within each group.';
    }else if(key==='ordered'){
      graphic=box(2,32,75,'Center','vectors')+arrow(79,52)+box(99,32,67,'PCA','axes')+
        '<path d="M166 52H182V16H194M182 52H194M182 52V90H194"/>'+
        box(194,2,103,'Positive')+box(194,38,103,'Negative')+box(194,76,103,'Central');
      caption='Find the main directions of variation. Pick examples that stand out in each direction, then examples close to the center. Each sentence can appear only once.';
    }else if(key==='adaptive'){
      graphic=box(2,32,74,'Hybrid','top K')+arrow(78,52)+box(98,32,78,'Vendi','ESS')+
        '<path d="M176 52H186V23H197M186 52V85H197"/>'+box(197,3,100,'Below limit','Run MMR')+box(197,65,100,'Otherwise','Keep order');
      caption='Count how many distinct directions the hybrid results represent. Only rerank when this effective count falls below your threshold.';
    }else if(key==='qmac'){
      graphic=box(2,4,91,'Match pool')+box(2,48,91,'Text quality')+
        '<path d="M93 18H104V62H93"/>'+arrow(104,40)+box(124,20,70,'Adam','updates')+arrow(196,40)+box(216,20,82,'Hard','Top-K')+
        '<path d="M257 60V98H159V60m-4 4 4 -4 4 4"/>'+label(208,84,'Repeat');
      caption='Optimize the whole subset to match the pool at five scales while rewarding text quality. Keep the best fixed-size selection seen during training.';
    }else if(key==='coverage'){
      graphic=box(2,22,78,'Pool','anchors')+arrow(82,42)+box(102,22,97,'Coverage','gain')+arrow(202,42)+box(222,22,76,'Pick','largest')+
        '<path d="M260 62V98H150V62m-4 4 4 -4 4 4"/>'+label(205,83,'Update');
      caption='Use a seeded sample of sentences as reference points. Pick the sentence that best covers what earlier picks missed. This can surface themes outside the keyword list.';
    }else if(key==='dpp'){
      graphic=box(2,6,108,'Topic relevance')+box(2,60,108,'New meaning','vs. whole set')+
        '<path d="M110 20H120V80H110"/>'+arrow(120,50)+box(140,30,83,'Log-det','gain')+arrow(225,50)+box(245,30,53,'Pick','best');
      caption='Prefer a relevant sentence that contributes something new to the whole selection. A sentence can repeat a mix of earlier ideas even if it has no single close match.';
    }else{
      graphic=box(2,3,102,'Relevance')+box(2,49,102,'Similarity','to prior picks')+
        '<path d="M104 17H113V69H104"/>'+arrow(113,42)+box(133,22,84,'Weighted','difference')+arrow(218,42)+box(238,22,60,'Pick','best')+
        '<path d="M268 62V98H53V90m-4 4 4 -4 4 4"/>'+label(186,85,'Update and repeat');
      caption='Pick the most relevant sentence first. Lower the scores of sentences that repeat it, then pick again. A higher diversity weight favors different examples.';
    }
    return `<figure class="method-diagram"><svg viewBox="0 0 300 110" role="img" aria-label="How ${names[key]} works">${graphic}</svg><figcaption>${caption}</figcaption></figure>`;
  };
  const methodGuide=()=>`<div class="method-guide">${Object.entries(names).map(([key,name])=>`<div><strong>${name}</strong>${methodDiagram(key)}${descriptions[key]} ${({
    random:'With stratification enabled, the sampler cycles through nonempty strata. Record and speaker caps constrain eligibility. Retain the original draw for a random baseline.',
    baseline:'The sampler divides the budget evenly among enabled categories, assigns remainders in display order and redistributes unfilled quotas in a second pass.',
    plain:'The base score is 0.8 × maximum cosine similarity to an enabled query plus 0.11 per matched category, capped at 0.20 for the lexical component.',
    ordered:'Algorithm 2 penalizes absolute loadings on all other axes. Automatic mode uses ceil(K / 3) components and truncates the ordered result to K.',
    adaptive:'ESS = exp(entropy of the normalized cosine Gram spectrum). The trigger is strictly below min(threshold, K).',
    qmac:'Five Gaussian bands, each with 1,024 frequencies. Normalize distribution and quality losses against 128 equal-size samples and restore the best Adam checkpoint.',
    coverage:'For up to 128 seeded reference sentences, track the best positive cosine similarity to the selection. Pick the largest average increase. Topic scores and feedback do not affect the ranking.',
    dpp:'Greedy MAP adds the largest log-determinant gain for a cosine kernel with 0.01 diagonal regularization. Each sentence has quality exp(hybrid utility). Higher gain means more relevance or less redundancy.',
    hybrid:'At each iteration, MMR penalizes the maximum positive cosine similarity to previously selected candidates. A diversity weight of zero reproduces the hybrid ranking.'
  })[key]}</div>`).join('')}</div><p>Controls are drawn first and shared across methods. Candidates are the sentences you can choose from. Any of them may contain bias.</p>`;
  const tip=(id,text)=>`<span class="sample-tip"><button type="button" aria-label="About ${id}" aria-describedby="tip-${id}">?</button><span role="tooltip" id="tip-${id}">${text}</span></span>`;
  const countLabel = (n, noun)=>n+' '+noun+(n===1?'':'s');
  const german = JSON.parse($('pilot-pool')?.textContent || '[]');
  let pool = german.pool || german;
  if (!pool.length && !cloud?.ppcIndex) {
    const [head,...rows] = parseCsv(ppcSampleCsv);
    pool = rows.map(row=>{
      const get = key=>row[head.indexOf(key)] || '';
      return {id:get('ppc_document_id')+'#'+get('ppc_row_index'),doc:get('ppc_document_id'),source:get('ppc_source'),
        row:get('ppc_row_index'),date:get('ppc_date'),speaker:get('speaker'),party:get('party'),text:get('text'),before:get('context_before'),after:get('context_after')};
    }).filter(r=>r.text);
  }
  const pools = {de:german.pool ? german : {pool,windows:pool.length===20?[]:ppcWindows}};
  let language='de';
  let batch, review, ranked, selected, view='all';
  dialog('Selection and sampling', `<div id="sampler">
    <div id="index-load" role="status" hidden></div>
    <section id="sample-settings">
    <div class="c1-config"><div><strong>C1 · Sampling evaluation</strong>
      <p class="hint">Pool the candidate lists before manual selection. Run Ordered semantic diversity first to include it. Keep mandatory AI review off.</p></div>
      <button type="button" class="outline" id="prepare-screening">Review C1 pool</button></div>
    <div class="design-layout"><div class="design-fields">
    <h3>Corpus</h3><div class="sample-config main-choice">
    <label>Language<select id="sample-lang">${Object.entries(ppcProfiles).map(([key,p])=>`<option value="${key}">${p.name}</option>`).join('')}</select></label>
    <label id="pool-mode-label">Data pool<select id="pool-mode"><option value="indexed">Standard pool</option><option value="expanded">Expanded pool</option></select></label></div>
    <select hidden aria-label="Sampling method" id="sample-method-select">${Object.keys(names).map(k=>`<option value="${k}">${names[k]}</option>`).join('')}</select>
    <h3>Sampling method ${tip("method","Choose a starting draw. You can compare other available methods on the same pool and seed before confirming.")}</h3>
    <div class="method-options" role="group" aria-label="Sampling method">${selectable.map(([k,title])=>`<button type="button" data-method="${k}" aria-pressed="false">
    <strong>${title}</strong><span class="mini-flow" aria-hidden="true">${methodDiagram(k).match(/<svg[\s\S]+?<\/svg>/)[0]}</span><span>${descriptions[k]}</span></button>`).join('')}</div>
    <section class="research-config" id="research-config" hidden>
      <h3 id="research-name"></h3>
      <div class="sample-config">
        <label id="ordered-control">PCA components (0 = automatic)<input type="number" min="0" max="384" value="0" id="sample-components"></label>
        <label id="adaptive-control">Vendi threshold · effective sentences<input type="number" min="1" max="500" step="any" value="2" id="sample-vendi"></label>
        <label id="diversity-control">MMR diversity weight<input id="sample-diversity" type="number" min="0" max="0.9" step="0.05" value="0.35"></label>
      </div>
      <div id="qmac-settings" hidden>
        <div class="sample-config">
          <label>Text preset<select id="sample-preset">${Object.keys(ResearchSampling.presets).map(key=>`<option value="${key}">${key.replace('-',' · ')}%</option>`).join('')}</select></label>
          <label>Maximum steps<input type="number" min="1" max="1024" value="1024" id="sample-steps"></label>
          <label>Batch size<input type="number" min="1" max="1024" value="128" id="sample-batch"></label>
          <label>Compute<select id="sample-engine"><option value="js">Browser CPU</option>${document.querySelector('meta[name="local-review"]')?'<option value="cpu">PyTorch CPU</option><option value="cuda">PyTorch CUDA</option>':''}</select></label>
          <label id="tuning-control">Optuna trials (0 = off)<input type="number" min="0" max="128" value="0" id="sample-trials"></label>
        </div>
        <p class="hint">Preset percentages identify the paper’s training budgets. Your candidate count stays fixed. Five bands × 1,024 frequencies and 128 random subsets. Large runs can take several minutes.</p>
        <details><summary>Text quality and optimization</summary>
          <p>Default PPC scores combine topic similarity, surrounding context and letter density. Supply calibrated scores for each eligible ID to use an external text judge. Optuna is available with the local tensor engine. Use 128 trials to match the paper’s trial count.</p>
          <button type="button" class="outline small" id="quality-export">Export eligible texts for scoring</button>
          <label class="field">Optional JSON mapping candidate IDs to quality scores<textarea id="quality-json" rows="2" placeholder='{"candidate-id": 0.9}'></textarea></label>
        </details>
      </div>
      <p id="research-summary" class="hint" role="status"></p>
      <button type="button" id="solve-research" class="outline">Run selection</button>
    </section>
    <h3>Assignment ${tip("assignment","The assignment size includes random controls. Draw extra candidates to give yourself more options during selection.")}</h3>
    <div class="assignment-plan">
        <div class="sample-config">
      <label>Assignment size<input id="sample-size" type="number" min="1" max="500" value="10" required></label>
      <label>Random controls<input id="sample-controls" type="number" min="0" max="500" value="4" required></label>
      <label>Candidate pool<input id="sample-limit" type="number" min="0" max="500" value="38" required></label>
    </div>

    <div id="sample-mix" aria-hidden="true"><span></span></div>
    <div id="sample-plan" role="status"></div>
    <details class="sampling-help"><summary>How do controls and candidates work?</summary>
      ${samplingGuide()}
      <p>For example, an assignment of 10 with 4 controls leaves 6 places. Choose those 6 from the candidate pool manually or use optional AI review. Annotators see the same task for all 10.</p>
    </details>
    </div>
    <label class="review-choice"><input type="checkbox" id="sample-llm"><span><strong>Require AI review before assignment</strong><small id="review-help"></small></span></label>
    </div>
    <aside class="design-preview"><h3>Live preview</h3><p class="hint" id="pool-count"></p>
    <div id="preview-stats"></div><div id="preview-mix"></div><div id="method-preview"></div><div id="preview-distribution"></div></aside></div>
    <details class="method-help"><summary>Compare sampling methods and formulas</summary>${methodGuide()}</details>
    <h3>Advanced settings</h3>
    <details class="setup-option" id="sample-filters"><summary>Source &amp; limits <small id="filter-summary"></small></summary>
      <div class="sample-config" id="corpus-filters"><label>Country<select id="sample-country"></select></label><label>Document type<select id="sample-doc_type"></select></label><label>Unit<select id="sample-granularity"></select></label></div>
    <div class="sample-config">
      <label>Start year<input id="sample-from" type="number" required></label>
      <label>End year<input id="sample-to" type="number" required></label>
      <label>Party<select id="sample-party"></select></label>
    </div>
    <div class="sample-config">
      <label>Source<select id="sample-source"></select></label>
      <label>Chamber<select id="sample-house"></select></label>
      <label>Balance by<select id="sample-strata"><option value="decade">Decade</option><option value="year">Year</option><option value="source">Source</option><option value="party">Party</option><option value="house">Chamber</option><option value="random">No balancing</option></select></label>
    </div>
    <div class="sample-config"><label>Maximum sentences per record
      <input id="sample-cap" type="number" min="1" max="500" value="1" required>
    </label><label>Maximum per named speaker<input id="sample-speaker" type="number" min="0" max="500" value="0" required></label></div>
    <span class="hint">Limits apply across controls and candidates. A speaker limit of 0 allows repeats. Missing speaker names are exempt.</span>

    </details>
    <details class="setup-option" id="sample-advanced"><summary>Search &amp; reproducibility <small id="search-summary"></small></summary>
          <details id="query-help"><summary>Semantic retrieval and diversity</summary>
      <p>MiniLM encodes each sentence with adjacent context. Retrieval uses the maximum cosine similarity to the enabled query embeddings below. Lexical matches increase the relevance score. Higher MMR diversity weights increase the redundancy penalty. Clear a term category to disable its semantic example. Custom terms add lexical matches only.</p>
      <ol id="query-list"></ol>
    </details>
    <label class="field">Candidate search<select id="sample-strategy"><option value="broad">Multiple categories · editable terms</option><option value="legacy">German legacy rules · two categories</option></select></label>
    <details id="sample-terms"><summary>Edit search categories and local terms</summary>
      <p>These starting terms need local review. Use commas between phrases and a final * for word endings. Clear a field to exclude that category. Fully random assignments skip this search.</p>
      <div id="term-inputs"></div>
    </details>

      <div class="object-tabs"><label class="field">Random seed<input id="sample-seed" type="number" min="0" max="4294967295" required value="1"></label>
      <button type="button" class="outline small" id="new-seed">Generate new seed</button></div>
      <p class="hint">The audit saves this number. Reuse it with the same data and settings to reproduce the draw. Generate a new one for a different draw.</p>

    </details>
    <details class="setup-option" id="sample-data"><summary>Corpus data <small>Coverage</small></summary>
      <p class="hint" id="corpus-description"></p>
    <details id="corpus-redraw" hidden><summary>Draw from all local PPC files</summary>
      <p class="hint">Scan all files for this language using your current filters. This may take several minutes.</p>
      <div id="corpus-tools" hidden>
        <div class="sample-config">
          <label>Target pool size<input id="corpus-budget" type="number" min="1" max="20000" value="2000"></label>
          <label>Corpus seed<input id="corpus-seed" type="number" min="0" max="4294967295" value="2028"></label>
          <label>Max per record<input id="corpus-cap" type="number" min="1" max="50" value="1"></label>
        </div>
        <p class="hint">Each file receives the same rounded-up quota. Files with fewer eligible sentences can fall short. Expand year bounds manually to include earlier or later records.</p>
        <button type="button" class="outline small" id="run-corpus">Scan and index</button>
        <p role="status" id="corpus-progress"></p>
      </div>
    </details>

      <details id="row-windows"><summary>Load specific PPC rows</summary><label class="field">PPC row offsets for refresh<input id="sample-offsets" maxlength="500"></label>
      <p class="hint">Enter up to 30 comma-separated starting rows. Refresh reads 50 records per window. Only successful refreshes replace the current data. The loaded offsets appear in the sampling method.</p>
      <button class="outline small" type="button" id="fetch-ppc" ${hosted&&!cloud?'hidden':''}>Load row windows</button></details>
    </details>
    <details class="setup-option" id="sample-method"><summary>Sampling protocol <small>Counts by decade</small></summary>
      <div id="sample-breakdown"></div>
      <ol>
        <li><strong>Filter.</strong> Apply all selected metadata filters, including both endpoint years. Sentence targets have 55–360 characters and final punctuation. We retain up to 450 characters of the adjacent sentence on each side within the same record. For duplicate sentences, keep the first occurrence after lowercasing and removing punctuation and spaces.</li>
        <li><strong>Draw controls.</strong> Shuffle eligible sentences using the saved seed. Under balancing, visit each available stratum once per round, in order of first appearance after shuffling. Skip exhausted strata and capped speakers or speeches. Without balancing, take the shuffled sequence from the end. Controls can contain cue words.</li>
        <li><strong>Find candidates.</strong> Random draws continue the control rotation. Hybrid ranks by 0.8 × semantic similarity + 0.11 per matched category (bonus capped at 0.20). Within the least represented strata, diversity subtracts weight × maximum positive similarity to earlier picks from (1 − weight) × relevance. Semantic coverage maximizes average positive cosine gain on up to 128 seeded anchors. Relevance DPP maximizes regularized log-determinant gain. For keyword draws, split places evenly across enabled categories, assigning remainders in display order. Draw each category in that order, then fill shortages in a second pass. The first matching category that draws a sentence keeps it. All its matches are recorded. Model ranking can change the final mix.</li>
        <li><strong>Apply the speech limit.</strong> At a limit of 3, a speech that contributes 1 control can contribute at most 2 candidates. Rejected candidates still count toward this limit. Surrounding text is shown for context only.</li>
      </ol>
      <details id="legacy-patterns"><summary>Exact German matching rules</summary><p>Patterns test the sentence itself. They ignore case.</p>
        <strong>Indirect cues</strong><p><code>${h(String(ppcRules.indirect))}</code></p>
        <strong>Group terms</strong><p><code>${h(String(ppcRules.explicit))}</code></p></details>
    </details>
    </section>
    <section id="sample-results" hidden>
    <div class="review-top"><strong id="draw-count" role="status"></strong>
    <div id="review-nav"><button type="button" data-section="charts">Charts</button><button type="button" data-section="tools">Review tools</button></div></div>
    <section id="sample-charts" hidden></section>
    <section id="method-compare" hidden></section>
    <section id="review-tools" hidden>
    <section class="panel" id="screening-tools" hidden>
      <h3>C1 · Sampling evaluation</h3>
      <p id="screening-count"></p>
      <p class="hint">Pool the original draws before AI review or manual selection. Each sentence appears once in shuffled order. Annotators see the source context. Only organizers see method membership and control status.</p>
      <button type="button" class="outline" id="screening-add">Add C1 pool to Setup</button>
    </section>
    <section id="learning-box" hidden>
      <strong>Active learning</strong>
      <p class="hint">Mark useful research examples as relevant, including counterexamples. Label at least one relevant and one other candidate to train the next round. Every fourth pick prioritizes uncertainty. Controls stay fixed. Advancing retires this entire candidate pool. Save feedback before closing or changing the design.</p>
      <p id="learn-status" role="status"></p>
      <div class="object-tabs"><button type="button" id="next-round" class="outline small">Learn and draw next round</button>
      <button type="button" class="quiet" id="save-round">Save feedback</button>
      <button type="button" class="quiet" id="load-round">Resume feedback</button><input type="file" id="round-file" hidden accept=".json"></div>
    </section>
    <section id="model-panel">
    <strong id="quality-title">Optional AI review</strong>
      <p id="ranking-plan"></p>
    <details><summary>Which candidates pass?</summary>
      <p>The model reads the sentence, its date and available adjacent context. It scores three questions from 0 (absent) to 4 (strong).</p>
      <ol><li>Can a reader identify a social group, even if unnamed?</li><li>Is there enough context to interpret the statement?</li><li>Can annotators compare a direct claim with an implied or alternative reading?</li></ol>
      <p>We require model acceptance, at least 2 on each question and a sum of 9 or more. For example, 4 + 4 + 1 fails despite totaling 9. A rebuttal of a stereotype can score highly.</p>
      <p>We take the highest totals first. If two candidates tie for the last place, the earlier draw wins. This can favor indirect cues, which are drawn first. We leave unfilled places empty if too few pass. Checkboxes let you override the ranking.</p>
      <p>Import a review for the exact candidate IDs in your exported batch. The audit records both the automatic picks and your final choices.</p></details>
    <div class="object-tabs">
    <button type="button" class="outline small" id="rank-ppc" hidden>Run OpenAI review</button>
    <button type="button" class="outline small" id="save-batch">Export batch</button>
    <button type="button" class="outline small" id="load-review">Import review</button>
    <input type="file" id="review-file" accept=".json" hidden></div>
    <p class="hint" id="review-method"></p>
    </section>
    <button type="button" class="quiet" id="sample-audit">Download audit JSON</button></section>
    <section id="review-list" hidden>
    <div class="object-tabs"><select aria-label="Show samples" id="sample-view"><option value="all">All samples</option><option value="random">Random candidates</option><option value="chosen">Selected</option><option value="control">Controls</option>${Object.entries(ppcThemes).map(([key,label])=>`<option value="${key}">${label}</option>`).join('')}<option value="excluded">Unselected</option></select>
    <button type="button" id="clear-candidates" class="outline small">Clear candidates</button><button type="button" id="restore-picks" class="outline small">Restore automatic picks</button></div>
    <div id="sample-list"></div>
    </section><section id="confirm-draw" hidden><div id="confirm-summary"></div>
    <label class="field">Assignment passage name<input id="sample-name" maxlength="100" value="PPC · Group references and bias"></label>
    <label class="check-field"><input id="sample-schema" type="checkbox" checked> Include the five implicit reference and bias categories in the active schema for new assignments</label>
    <p class="hint">The new passage mixes controls and selected targets. Save the audit for the original order, retrieval cues, scores and overrides. These are withheld from annotators.</p></section></section><div id="sample-error" role="alert"></div></div>`,
    'Compare methods →',()=>{
      if(job)return false;
      if (!$('sample-settings').hidden) {navigate('compare');return false;}
      if(section==='compare'||section==='charts'&&comparison){navigate('list');return false;}
      if(mustReview()&&!review){showSection('tools');$('model-panel').scrollIntoView({block:'nearest'});return false;}
      if(section!=='confirm'){navigate('confirm');return false;}
      if (!$('sample-name').value.trim()) {$('sample-name').focus();return fail('Enter an assignment passage name.');}
      if (!batch || !selected.size) return fail('Draw a batch and select at least one sentence.');
      if (mustReview() && (!review || [...extras.values()].some(row=>!row.rating)))
        return fail('Complete AI review before adding these sentences.');
      const rows = allRows().filter(r=>selected.has(r.id)).sort((a,b)=>a.id.localeCompare(b.id));
      const id = crypto.randomUUID();
      const item = {id,title:$('sample-name').value.trim(),source:`PPC · ${language}/train`,
        ...csvSamples([['text','context_before','context_after','speaker','party','date','source_id','ppc_source','ppc_row_index','candidate_id','language','country','house','doc_type','granularity','shard','file_row'],
          ...rows.map(r=>[r.text,r.before,r.after,r.speaker,r.party,r.date,r.doc,r.source,String(r.row),r.id,language,r.country??ppcProfiles[language].country,r.house??(language==='de'?'Bundestag':''),r.doc_type,r.granularity,r.shard,String(r.fileRow??'')])],0)};
      if ($('sample-schema').checked) {
        const next = extendInference(schemaDefinition,state.retiredLabels);
        if (!next) return fail('Schema conflict or too many categories. Review the schema first or uncheck the extension.');
        state.schemaDefinition = schemaDefinition = next;
        schemaModel = buildSchemaModel(next);
        ({schema,codes,order} = schemaModel);
        availableSections = new Set(schema.map(([section])=>section));
        activeSection = null;
      }
      item.samplingAudit = audit(id);
      completed=true;delete state.samplingDraft;
      state.passages.push(item);
      save();
      selectPassage(id);
      assignmentStatus('Selected PPC passage ready. Create an assignment to share it.');
    });
  const root = $('sampler');
  root.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&e.target.closest('.sample-tip')){
      e.preventDefault();
      e.target.blur();
    }
  });
  const fail = message=>{ $('sample-error').textContent = message; return false; };
  const number = key=>Number($('sample-'+key).value);
  const saveJson = (data,name)=>downloadFile(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),name);
  // Learning history belongs to a particular pool and sampling design.
  const indexes=JSON.parse($('pilot-index')?.textContent||'{}');
  let index=null, feedback={}, excluded=[], history=[], labels={}, design='', comparison=null;
  const method=()=>$('sample-method-select').value;
  const usesVectors=id=>['hybrid','plain','coverage','dpp','ordered','adaptive','qmac'].includes(id);
  function vectorOptions(enabled){
    for(const opt of $('sample-method-select').options)opt.disabled=usesVectors(opt.value)&&!enabled;
  }
  const isHybrid=()=>usesVectors(method()) && keep()>0;
  const mustReview=()=>keep()>0 && $('sample-llm').checked;
  function getIndex() {
    if (!indexes[language]) throw Error('This pool has no matching index. Rebuild it with scripts/index-ppc.py or choose the baseline.');
    return index??=decodePpcIndex(indexes[language],pool,language);
  }
  const heavy=id=>id==='ordered'||id==='qmac';
  $('quality-export').onclick=()=>{
    try{
      const options=drawOptions();
      delete options.qmac.scoreJSON;
      const {items}=samplePpc(pool,options,getIndex(),{prepare:true});
      const ids=new Set(items.map(item=>item.id));
      const texts=pool.filter(row=>ids.has(language+'-'+row.row+'-'+row.id)).map(row=>({
        id:language+'-'+row.row+'-'+row.id,text:row.text,before:row.before,after:row.after
      }));
      saveJson({language,digest:indexes[language].digest,texts},'quality-input-'+language+'.json');
    }catch(e){fail(e.message);}
  };
  let solutions={},job=null;
  function solutionKey(o){
    const {diversity,vendiThreshold,requireReview,components,qmac,...common}=o;
    return JSON.stringify([indexes[language]?.digest,common,o.method==='qmac'?qmac:components]);
  }
  function findAnswer(o){
    const saved=solutions[o.method];
    return saved?.key===solutionKey(o)?saved.answer:null;
  }
  function researchOptions(){
    const engine=$('sample-engine').value;
    const raw=$('quality-json').value.trim();
    return {components:number('components'),vendiThreshold:number('vendi'),
      qmac:{preset:$('sample-preset').value,batch:number('batch'),steps:number('steps'),engine,
        trials:engine==='js'?0:number('trials'),...(raw?{scoreJSON:raw}:{})}};
  }
  function researchFields(){
    const key=method(),enabled=keep()>0;
    $('research-config').hidden=!enabled||!['hybrid','adaptive','qmac','ordered'].includes(key);
    $('research-name').textContent=names[key]+' settings';
    $('ordered-control').hidden=key!=='ordered';
    $('adaptive-control').hidden=key!=='adaptive';
    $('diversity-control').hidden=!['hybrid','adaptive'].includes(key);
    $('qmac-settings').hidden=key!=='qmac'||!localResearch;
    $('tuning-control').hidden=$('sample-engine').value==='js';
    $('solve-research').hidden=!heavy(key)||(key==='qmac'&&!localResearch);
    $('research-summary').textContent='';
    for(const field of $('research-config').querySelectorAll('input,textarea,select'))field.disabled=!!field.closest('[hidden]');
  }
  function describeResearch(draw){
    const meta=draw.semanticIndex;
    if(meta?.objective==='adaptive')return 'Initial Vendi ESS '+meta.ess.toFixed(3)+' · Threshold '+meta.threshold+' · '+(meta.reranked?'MMR activated':'Hybrid order retained');
    if(meta?.objective==='ordered')return meta.components+' centered components · Positive, negative and central selections';
    if(meta?.objective==='qmac')return meta.all?'All eligible candidates selected.':
      meta.engine+' · Best step '+meta.bestStep+' of '+meta.steps+' · Loss '+meta.best.toFixed(5)+' · '+meta.qualitySource;
    return '';
  }
  function localSolve(problem,signal){
    const source=ResearchSampling.workerSource+`
      self.onmessage=({data})=>{
        try{
          const answer=ResearchSampling.solve(data,(stage,n,total)=>postMessage({stage,n,total}));
          postMessage({answer});
        }catch(e){postMessage({error:e.message});}
      };`;
    const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'}));
    return new Promise((resolve,reject)=>{
      const worker=new Worker(url);
      const done=()=>{worker.terminate();URL.revokeObjectURL(url);};
      signal.addEventListener('abort',()=>{done();reject(Error('Selection cancelled.'));},{once:true});
      worker.onerror=e=>{done();reject(Error(e.message||'Selection worker failed.'));};
      worker.onmessage=({data})=>{
        if(data.stage){$('research-summary').textContent=data.stage+' · '+data.n+' / '+data.total;return;}
        done();
        if(data.error)reject(Error(data.error));else resolve(data.answer);
      };
      worker.postMessage(problem);
    });
  }
  $('solve-research').onclick=async()=>{
    if(method()==='qmac'&&!localResearch)return;
    if(job){job.abort();return;}
    if(!root.closest('form').reportValidity())return;
    const button=$('solve-research');
    const controller=job=new AbortController();
    const fields=[...$('sample-settings').querySelectorAll('input,select,textarea,button')].filter(el=>el!==button&&!el.disabled);
    try{
      clearTimeout(previewTimer);
      const options=drawOptions(),key=solutionKey(options);
      fields.forEach(el=>el.disabled=true);
      submit.disabled=true;stepState(0);
      button.textContent='Cancel';
      $('research-summary').textContent='Preparing cached embeddings…';
      let answer;
      if(method()==='qmac'&&options.qmac.engine!=='js'){
        $('research-summary').textContent='Running tensor optimizer…';
        const response=await fetch('/sample',{method:'POST',headers:{'Content-Type':'application/json'},signal:controller.signal,
          body:JSON.stringify({mode:$('pool-mode').value,digest:indexes[language].digest,options})});
        const data=await response.json();
        if(!response.ok)throw Error(data.error);
        answer=data.solution;
      }else{
        const problem=samplePpc(pool,options,getIndex(),{prepare:true});
        answer=await localSolve(problem,controller.signal);
      }
      if(controller.signal.aborted||!root.isConnected)return;
      solutions[method()]={key,answer};
      previewKey=null;
      fail('');
    }catch(e){if(root.isConnected)fail(e.name==='AbortError'?'Selection cancelled.':e.message);}
    finally{
      job=null;
      if(root.isConnected&&$('modal').open){
        fields.forEach(el=>el.disabled=false);
        button.textContent='Run selection';
        updatePlan();persist();
      }
    }
  };
  $('modal').addEventListener('close',()=>job?.abort(),{once:true});
  let cachedPreview, previewKey;
  const drawCache={};
  const drawRuntime=options=>({cache:drawCache,solve:()=>findAnswer(options)});
  function previewDraw(options) {
    const key=JSON.stringify(options);
    if (previewKey!==key) {
      const existing=draws[method()];
      cachedPreview=existing&&JSON.stringify(existing.options)===key
        ? existing : samplePpc(pool,options,isHybrid()?getIndex():null,drawRuntime(options));
      previewKey=key;
    }
    return cachedPreview;
  }
  function summary() {
    const positive=Object.values(labels).filter(v=>v===1).length;
    const count=Object.keys(labels).length;
    $('learn-status').textContent='Round '+(history.length+1)+' · '+Object.keys(feedback).length+' previous labels · '+positive+' relevant / '+(count-positive)+' other this round';
    $('next-round').disabled=!count;
  }
  function clearLearning() {
    sessionKey='';drafts={};draws={};
    feedback={};excluded=[];history=[];labels={};design='';batch=null;previewKey=null;
  }
  function learningDesign(options) {
    const {feedback,excluded,round,method,diversity,requireReview,components,vendiThreshold,qmac,...fixed}=options;
    return JSON.stringify({...fixed,index:indexes[language]?.digest});
  }

  let draws={}, drafts={}, sessionKey='', page=0, uniqueOnly=false;
  function prepareComparison(options) {
    const key=JSON.stringify([design,history.length,options.requireReview,number('size'),number('diversity'),options.excluded,options.feedback,options.components,options.vendiThreshold,options.qmac]);
    if(key!==sessionKey) {
      sessionKey=key;
      drafts={};
      draws={};
      page=0;
      uniqueOnly=false;
      section='compare';
      pair.splice(0,2,method()==='baseline'?'random':'baseline',method());
    }
    const active=method();
    draws[active]=batch;
    const comparable=options.limit && options.terms;
    if(comparable) for(const id of Object.keys(names)) {
      if(draws[id]) continue;
      const semantic=usesVectors(id);
      if(semantic&&!indexes[language]) continue;
      const config={...options,method:id==='plain'?'hybrid':id,diversity:id==='plain'?0:number('diversity')};
      if(heavy(id)&&!findAnswer(config))continue;
      if(id==='adaptive'&&(options.vendiThreshold<1||draws.plain?.rows.filter(r=>r.group!=='control').length!==options.limit))continue;
      draws[id]=samplePpc(pool,config,semantic?getIndex():null,drawRuntime(config));
    }
    comparison=null;
    if(!comparable) return;
    const methods={};
    for(const [id,draw] of Object.entries(draws)) {
      methods[id]=compareDraws(draw,draw).baseline;
      methods[id].diversity=draw.options.method==='hybrid'?draw.options.diversity:null;
      if(draw.semanticIndex?.objective) methods[id].objective=draw.semanticIndex.objective;
    }
    comparison={...compareDraws(draws.baseline,batch),methods,active};
  }
  const pair=['baseline','hybrid'];
  let section='compare', extras=new Map();
  const allRows=()=>[...ranked,...extras.values()];
  let dimension='source';
  const dimensions={source:'Source',doc_type:'Document type',country:'Country',decade:'Decade',party:'Party',speaker:'Speaker',cue:'Search cues'};
  function partyLabel(row){
    const party=row.party?.trim();
    return !party||/^(?:N\/?A|unknown|null)$/i.test(party)?'Unknown':party;
  }
  function coverage(chosen){
    const {rows}=eligiblePpc(pool,batch.options);
    const patterns=Object.entries(cuePatterns(language,batch.options.terms));
    const groups=new Map();
    function add(row,selectedRow){
      const keys=dimension==='cue'?patterns.filter(([,pattern])=>pattern.test(batch.options.terms?row.text.normalize('NFC').toLocaleLowerCase(language):row.text)).map(([key])=>ppcThemes[key]):
        [dimension==='decade'?row.date.slice(0,3)+'0s':dimension==='party'?partyLabel(row):row[dimension]||'Unknown'];
      if(!keys.length) keys.push('No matching cue');
      for(const key of keys){
        if(!groups.has(key)) groups.set(key,{key,count:0,picks:[]});
        const item=groups.get(key);
        if(selectedRow) item.picks.push(row); else item.count++;
      }
    }
    rows.forEach(r=>add(r,false));chosen.forEach(r=>add(r,true));
    const pct=n=>(100*n).toFixed(1)+'%';
    const values=[...groups.values()].map(g=>({...g,a:g.count/rows.length,b:g.picks.length/(chosen.length||1)}));
    values.sort((x,y)=>Math.abs(y.b-y.a)-Math.abs(x.b-x.a)||y.count-x.count);
    const largest=values[0];
    return `<section class="coverage"><div class="review-top"><h3>What changed in the selection?</h3>
      <select id="coverage-field" aria-label="Compare distribution by">${Object.entries(dimensions).map(([k,title])=>`<option value="${k}" ${k===dimension?'selected':''}>${title}</option>`).join('')}</select></div>
      <p>${!chosen.length?'Select sentences to compare their distribution.':Math.abs(largest.b-largest.a)<0.0005?'The shares match for this grouping.':`<strong>${h(largest.key.replaceAll('_',' '))}</strong> has the largest shift, from ${pct(largest.a)} of eligible sentences to ${pct(largest.b)} of your selection.`}</p>
      <div class="chart-key"><span>Eligible · ${rows.length.toLocaleString()}</span><span>Selected · ${chosen.length}</span></div>
      <p class="hint">Sorted by absolute percentage-point gap. ${dimension==='cue'?'A sentence can match multiple categories. Cues do not establish bias.':'Shares describe this filtered index. Balancing and small samples can produce large gaps.'}</p>
      <div class="coverage-scroll">${values.map(({key,count,picks,a,b})=>`<details><summary><span>${h(key.replaceAll('_',' '))}</span><span class="bar-pair"><i style="width:${100*a}%"></i><i style="width:${100*b}%"></i></span><span>${pct(a)} → ${chosen.length?pct(b):'—'}</span></summary>
        <p>${count.toLocaleString()} eligible · ${picks.length} selected</p>
        ${picks.map(r=>`<p lang="${language}"><small>${h(r.date)} · ${r.group==='control'?'Control':'Candidate'}</small><br>${h(r.text)}</p>`).join('')||'<p>No selected sentence in this group.</p>'}</details>`).join('')}</div></section>`;
  }
  $('sample-charts').onchange=e=>{if(e.target.id==='coverage-field'){dimension=e.target.value;renderCharts();}};
  function breakdownCharts(chosen){
    const {rows}=eligiblePpc(pool,batch.options);
    return ['decade','party'].map(key=>{
      const groups=new Map();
      for(const [index,items] of [rows,chosen].entries())for(const r of items){
        const name=key==='decade'?r.date.slice(0,3)+'0s':partyLabel(r);
        if(!groups.has(name))groups.set(name,[name,0,0]);
        groups.get(name)[index+1]++;
      }
      const counts=[...groups.values()].sort((a,b)=>key==='party'?b[1]-a[1]:a[0].localeCompare(b[0]));
      return `<section><h3>${key==='party'?'Party representation':'Temporal distribution'}</h3>
        <p class="hint">${key==='party'?'Missing affiliations and NA entries are grouped as unknown.':'Compare the selected share with each decade’s share of the eligible pool.'}</p>
        ${shareBars(counts,rows.length,chosen.length,'Selected')}</section>`;
    }).join('');
  }
  function overlapChart(keys){
    if(!keys.length)return '';
    const matrix=ppcOverlap(keys.map(k=>comparison.methods[k]));
    const short={baseline:'Keyword',plain:'Hybrid',hybrid:'MMR',random:'Random',coverage:'Coverage',dpp:'DPP',ordered:'PCA',adaptive:'Adaptive',qmac:'QMAC'};
    return `<section><h3>Method overlap</h3><p class="hint">Shared candidates ÷ all distinct candidates in each pair of draws. Stronger shading indicates greater overlap. Controls excluded.</p>
      <div class="draw-table"><table class="overlap-matrix"><thead><tr><th>Draw</th>${keys.map(k=>`<th scope="col">${short[k]}</th>`).join('')}</tr></thead>
      <tbody>${matrix.map((line,i)=>`<tr><th scope="row">${short[keys[i]]}</th>${line.map(({shared,union})=>`<td style="--strength:${union?Math.round(32*shared/union):0}%">${union?Math.round(100*shared/union)+'%':'—'}<small>${shared} / ${union}</small></td>`).join('')}</tr>`).join('')}</tbody></table></div></section>`;
  }
  function diversityChart(chosen){
    const stats=indexes[language]&&ppcSimilarity(chosen,getIndex().vectors);
    if(!stats?.count)return '<section><h3>Semantic diversity</h3><p>'+(!stats?'This pool has no matching embeddings.':'Select two or more sentences to compare meaning.')+'</p></section>';
    const {bins,count,closest}=stats;
    const ranges=['Below 0.2','0.2 – <0.4','0.4 – <0.6','0.6 – <0.8','0.8 – 1.0'];
    return `<section><h3>Semantic diversity</h3>
      <p class="hint">MiniLM cosine similarity for ${count.toLocaleString()} selected sentence pairs, including controls. Higher scores suggest more similar content.</p>
      <div class="similarity-hist">${bins.map((n,i)=>`<div><span>${ranges[i]}</span><span class="chart-track"><i style="width:${100*n/Math.max(...bins)}%"></i></span><b>${n.toLocaleString()}</b></div>`).join('')}</div>
      <details><summary>Closest pair · ${closest.score.toFixed(3)}</summary>${[closest.i,closest.j].map(i=>`<p lang="${language}">${h(chosen[i].text)}</p>`).join('')}</details></section>`;
  }
  function rationale(k,row){
    const r=row.retrieval;
    if(k==='random')return 'Seeded draw · No relevance score';
    const hits=Object.values(row.matches||{}).map(t=>'“'+h(t)+'”').join(', ');
    if(k==='ordered'&&r)return (r.component?'PC '+r.component+' · '+r.part:'Central · Infinity norm')+' '+r.score.toFixed(3);
    if(k==='qmac'&&r)return 'Selector '+r.score.toFixed(5)+' · Text quality '+r.quality.toFixed(3);
    if(k==='adaptive'&&r)return describeResearch(draws.adaptive)+' · Score '+r.score.toFixed(3);
    if(k==='coverage'&&r)return 'Mean coverage gain +'+r.score.toFixed(4);
    if(k==='dpp'&&r)return 'Log-det gain '+r.score.toFixed(3)+' · '+(r.acquisition==='uncertainty'?'Uncertainty round':'Relevance '+r.relevance.toFixed(3));
    if(!r)return h(ppcThemes[row.group]||row.group)+(hits?' · '+hits:'');
    return `<strong>${r.acquisition==='uncertainty'?'Uncertainty':k==='hybrid'?'MMR':'Relevance'} ${r.score.toFixed(3)}</strong> · ${h(ppcThemes[r.topic]||r.topic)} · Cosine ${r.semantic.toFixed(2)}${k==='hybrid'?' · Prior similarity '+r.similarity.toFixed(2):''}${hits?' · '+hits:''}`;
  }
  function renderCharts(){
    const chosen=allRows().filter(r=>selected.has(r.id));
    const fmt=n=>n.toLocaleString();
    const methods=Object.keys(names).filter(k=>comparison?.methods[k]);
    const frame=pools[language].frame;
    const reviewed=new Map();
    for(const k of methods) for(const [id,label] of Object.entries(k===method()?labels:drafts[k]?.labels||{})){
      if(reviewed.has(id)&&reviewed.get(id)!==label) reviewed.set(id,null);
      else reviewed.set(id,label);
    }
    $('sample-charts').innerHTML=`
      <div class="chart-counts">${[[frame?frame.rows:null,'Corpus records'],[pool.length,'Pool sentences'],[batch.eligible,'Eligible sentences'],[chosen.length,'Selected']].map(([n,label])=>`<div><strong>${n==null?'—':fmt(n)}</strong>${label}</div>`).join('')}</div>
      <p class="hint">${frame?'The first stage targets '+fmt(frame.budget)+' sentences across '+frame.shards+' files. File quotas and shortages affect the actual count. ':''}${fmt(pool.length-batch.matched)} excluded by filters · ${fmt(batch.matched-batch.eligible)} duplicates removed.</p>
      <div class="chart-panels">${coverage(chosen)}<section><h3>Where do the sentences go?</h3>
      <p class="hint">Source → sampling role → final choice. Each flow is proportional to its sentence count in the current draw, including manual additions.</p>
      ${sampleFlow(allRows(),selected)}</section>
      ${overlapChart(methods)}${diversityChart(chosen)}${breakdownCharts(chosen)}</div>
      ${methods.length?`<section class="method-yield"><h3>What did each method contribute?</h3><div class="draw-table"><table><thead><tr><th>Method</th><th>Drawn</th><th>Unique</th><th>No cue</th><th>Selected</th><th>Relevant / judged</th></tr></thead><tbody>
      ${methods.map(k=>{
        const m=comparison.methods[k], judged=m.ids.filter(id=>[0,1].includes(reviewed.get(id)));
        return `<tr><td>${names[k]}</td><td>${m.ids.length}</td><td>${m.ids.filter(id=>!methods.some(j=>j!==k&&comparison.methods[j].ids.includes(id))).length}</td><td>${m.withoutCue}</td><td>${m.ids.filter(id=>selected.has(id)).length}</td><td>${judged.length?judged.filter(id=>reviewed.get(id)).length+' / '+judged.length:'—'}</td></tr>`;
      }).join('')}</tbody></table></div><p class="hint">Controls excluded. Unique picks appear in one method only. No cue means no search term matched. Shared sentences count in every method that found them. Relevance uses human feedback in this round, excluding conflicts. Unjudged samples have no score.</p></section>`:''}`;
  }
  function showSection(next) {
    section=next==='compare'&&!comparison?'list':next;
    $('method-compare').hidden=section!=='compare';
    $('sample-charts').hidden=section!=='charts';
    if(section==='charts') renderCharts();
    $('review-list').hidden=section!=='list';
    $('review-tools').hidden=section!=='tools';
    $('review-tools').prepend(mustReview()&&!review?$('model-panel'):$('screening-tools'));
    for(const btn of $('review-nav').querySelectorAll('button')) {
      btn.hidden=btn.dataset.section==='compare'&&!comparison;
      btn.setAttribute('aria-pressed',btn.dataset.section===section);
    }
    const confirm=section==='confirm', pending=mustReview()&&!review;
    $('confirm-draw').hidden=!confirm;
    if(confirm){
      const picks=allRows().filter(r=>selected.has(r.id));
      const controls=picks.filter(r=>r.group==='control').length;
      $('confirm-summary').innerHTML=`<h3>Confirm assignment material</h3>
        <p>${ppcProfiles[language].name} · ${keep()?names[method()]:'Controls only'}${extras.size?' · Mixed draw':''} · ${review?'AI reviewed':pending?'AI review required':'Manual selection'}</p>
        <p><strong>${picks.length} of ${number('size')} requested</strong> · ${controls} controls · ${picks.length-controls} candidates</p>
        ${controls!==number('controls')||picks.length!==number('size')?'<p class="review-notice">The selection differs from the configured counts. Check the mix before adding it.</p>':''}
        <details><summary>Inspect selected sentences (${picks.length})</summary><ol>${picks.map(r=>`<li lang="${language}">${h(r.text)}</li>`).join('')}</ol></details>`;
    }
    const stage=confirm?3:section==='list'||section==='tools'||!comparison?2:1;
    stepState(stage);
    submit.disabled=confirm&&!pending&&!selected.size;
    submit.textContent=pending&&section!=='compare'?'Open AI review':confirm?'Add '+selected.size+' to Setup →':stage===1?'Select samples →':'Confirm selection →';
    $('modal-title').textContent=confirm?'Confirm selection':section==='charts'?'Sampling charts':section==='tools'?'Review tools':stage===1?'Compare methods':'Select samples';
    if(pending&&section==='tools')submit.textContent='Go to required AI review ↓';
    $('review-nav').querySelector('[data-section=tools]').innerHTML=icon('M3 6h5m4 0h5M3 14h9m4 0h1M8 4h4v4H8zM12 12h4v4h-4z')+(pending?'AI review required':'AI review & tools');
  }
  $('review-nav').onclick=e=>{if(e.target.dataset.section)navigate(e.target.dataset.section);};
  function compare() {
    const panel=$('method-compare');
    showSection(section);
    $('learning-box').hidden=!batch.semanticIndex||['coverage','ordered','qmac'].includes(method());
    if(batch.semanticIndex) summary();
    $('screening-tools').hidden=!comparison||mustReview();
    if(!comparison) return;
    const {methods,active}=comparison;
    const keys=Object.keys(names).filter(k=>methods[k]);
    const pooled=new Set(keys.flatMap(k=>methods[k].ids));
    const fixed=batch.rows.filter(r=>r.group==='control').length;
    $('screening-count').textContent=keys.length+' methods · '+pooled.size+' unique candidates + '+fixed+' controls. '+
      (methods.ordered?'':'Run Ordered semantic diversity in Configure to include it. ')+
      'This creates a separate passage and keeps your current selection.';
    $('screening-add').disabled=!pooled.size;
    if(pair.some(k=>!methods[k])) pair.splice(0,2,...keys.slice(0,2));

    const membership=new Map();
    for(const k of keys) for(const id of methods[k].ids) {
      if(!membership.has(id)) membership.set(id,[]);
      membership.get(id).push(k);
    }
    const lists=Object.fromEntries(keys.map(k=>[k,draws[k].rows.filter(r=>r.group!=='control')
      .map((row,i)=>({row,rank:i+1})).filter(({row})=>!uniqueOnly||membership.get(row.id).length===1)]));
    const narrow=window.matchMedia('(max-width:1050px)').matches && keys.length>2;
    const visible=narrow?pair:keys;
    const length=Math.max(1,...visible.map(k=>lists[k].length));
    page=Math.min(page,length-1);
    const options=k=>keys.map(id=>`<option value="${id}" ${id===k?'selected':''}>${names[id]}</option>`).join('');
    panel.innerHTML=`<div class="compare-nav">
      <button type="button" class="outline small" data-position="first" aria-label="First comparison" ${page?'':'disabled'}>First</button>
      <button type="button" class="outline small" data-position="-1" aria-label="Previous position" ${page?'':'disabled'}>←</button>
      <span aria-live="polite">${page+1} / ${length}</span>
      <button type="button" class="outline small" data-position="1" aria-label="Next position" ${page+1<length?'':'disabled'}>→</button>
      <button type="button" class="outline small" data-position="last" aria-label="Last comparison" ${page+1<length?'':'disabled'}>Last</button>
      ${mustReview()?'':'<button type="button" class="outline small" id="open-screening">Evaluate methods · C1</button>'}
      <label><input type="checkbox" id="unique-picks" ${uniqueOnly?'checked':''}> Unique only</label>
      <details><summary>How to compare</summary>${methodGuide()}<p>Each column follows its own draw order before AI review. Unique means only one method found the sentence in this draw. Shared picks count once. The counts describe coverage. They do not measure accuracy.</p>
      <p>Use a draw to switch drafts. Each keeps its own picks until the design changes, you start another round or close the window. Add individual sentences from any column to the current draft. When AI review is required, review each source draw first.</p>
      <div class="draw-table"><table><thead><tr><th>Method</th><th>No matching term</th><th>Dates</th><th>Named speakers</th></tr></thead><tbody>${keys.map(k=>`<tr><td>${names[k]}</td><td>${methods[k].withoutCue}</td><td>${methods[k].dates}</td><td>${methods[k].speakers}</td></tr>`).join('')}</tbody></table></div></details>
      </div>
      ${mustReview()&&!review?'<div class="review-notice">To select candidates, complete AI review or use Configure to switch to manual selection.</div>':''}
      <div class="method-grid" style="--columns:${visible.length>4?3:visible.length}">${visible.map((k,i)=>{
        const item=lists[k][page], row=item?.row, stats=methods[k];
        const source=k===active?{review,ranked}:drafts[k];
        const inActive=row&&methods[active].ids.includes(row.id);
        const rating=row&&source?.ranked.find(r=>r.id===row.id);
        const picked=row&&selected.has(row.id);
        const locked=mustReview()&&(!review||(!inActive&&!source?.review&&!picked));
        return `<article class="method-card" data-kind="${k}" data-active="${k===active}">
          ${narrow?`<select aria-label="Method in column ${i+1}" data-pair="${i}">${options(k)}</select>`:`<strong>${names[k]}</strong>`}
          <div class="method-description">${descriptions[k]}</div>
          <small>${stats.ids.length} found · ${stats.ids.filter(id=>membership.get(id).length===1).length} unique</small>
          ${k===active?'<strong class="active-draw">✓ Current draw</strong>':`<button class="outline small" type="button" data-use="${k}" ${stats.ids.length?'':'disabled'}>Use this draw</button>`}
          ${row?`<div class="pick-meta"><small>#${item.rank} · ${h(row.date)}</small>
          <button type="button" class="pick-button" data-add="${k}" data-row="${h(row.id)}" aria-pressed="${picked}" ${locked?'disabled':''}>${picked?'✓ Selected':locked?'Needs review':'+ Select'}</button></div>
          <p lang="${language}">${h(row.text)}</p>
          <div class="pick-reason">${rationale(k,row)}</div>
          <small class="membership" data-unique="${membership.get(row.id).length===1}">${membership.get(row.id).length===1?'Unique pick':'Also in '+membership.get(row.id).filter(id=>id!==k).map(id=>names[id]).join(', ')}${rating?.rating?' · AI '+rating.score+'/12':''}</small>
          <details><summary>Context &amp; source</summary><p lang="${language}">${h(row.before||'')} <b>${h(row.text)}</b> ${h(row.after||'')}</p><small>${h(row.source||'')} · ${h(row.speaker||'')} · ${h(sampleOrigin(row))} · ${h(row.id)}</small></details>`:'<p>No candidate at this position.</p>'}
        </article>`;
      }).join('')}</div>`;
  }
  const screenQuery=window.matchMedia('(max-width:1050px)');
  const resizeCompare=()=>{if($('sample-settings')?.hidden&&batch&&comparison&&$('sampler')?.isConnected) compare();};
  screenQuery.addEventListener('change',resizeCompare);
  $('modal').addEventListener('close',()=>screenQuery.removeEventListener('change',resizeCompare),{once:true});
  $('method-compare').onchange=e=>{
    if(e.target.id==='unique-picks'){uniqueOnly=e.target.checked;page=0;compare();}
    if(e.target.dataset.pair!==undefined) {
      const i=Number(e.target.dataset.pair);
      if(pair[1-i]===e.target.value) pair.reverse();
      else pair[i]=e.target.value;
      page=0;
      compare();
    }
  };
  function togglePick(row,on) {
    fail('');
    if(on) {
      const picked=allRows().filter(r=>selected.has(r.id));
      const speaker=r=>r.speaker?.trim().toLocaleLowerCase(language);
      if(picked.filter(r=>(r.row??r.doc)===(row.row??row.doc)).length>=batch.options.perSpeech)
        return fail('Record limit reached. Remove another sentence from this record first.');
      if(batch.options.perSpeaker&&speaker(row)&&picked.filter(r=>speaker(r)===speaker(row)).length>=batch.options.perSpeaker)
        return fail('Speaker limit reached. Remove another sentence from this speaker first.');
      if(row.addedFrom) extras.set(row.id,row);
      selected.add(row.id);
    } else {
      selected.delete(row.id);
      extras.delete(row.id);
    }
    renderRows();
  }
  $('method-compare').onclick=e=>{
    const {position:step,use,add,row}=e.target.dataset;
    if(step){page=step==='first'?0:step==='last'?Number.MAX_SAFE_INTEGER:page+Number(step);compare();$('method-compare').querySelector('[data-position="'+step+'"]')?.focus({preventScroll:true});return;}
    if(add) {
      const existing=allRows().find(r=>r.id===row);
      const source=(drafts[add]?.ranked||draws[add].rows).find(r=>r.id===row);
      togglePick(existing||{...source,addedFrom:add,reviewModel:drafts[add]?.review?.model},!selected.has(row));
      return;
    }
    if(!use) return;
    drafts[method()]={review,ranked,selected,labels,view,extras,message:$('review-method').textContent};
    $('sample-method-select').value=use;
    labels={};
    batch=null;
    draw();
  };
  function markFeedback(id,value) {
    if (value==='') delete labels[id]; else labels[id]=Number(value);
    summary();
  }
  $('next-round').onclick=()=>{
    const values=Object.values({...feedback,...labels});
    if (!Object.keys(labels).length || !values.includes(0) || !values.includes(1)) return fail('Label at least one relevant and one other example before training.');
    const previous={round:history.length+1,labels:{...labels},comparison,
      controls:batch.rows.filter(r=>r.group==='control').map(r=>r.id),
      selected:[...selected],model:review?.model||null};
    history.push(previous);
    Object.assign(feedback,labels);
    excluded.push(...comparison.hybrid.ids);
    labels={};
    let problem;
    try{
      if(!previewDraw(drawOptions()).rows.some(r=>r.group!=='control'))problem='No new candidates remain. Export this round or broaden the source pool.';
    }catch(error){problem=error.message;}
    if(problem) {
      history.pop();
      feedback=Object.assign({},...history.map(r=>r.labels));
      excluded=history.flatMap(r=>r.comparison.hybrid.ids);
      labels=previous.labels;
      return fail(problem);
    }
    batch=null;
    draw();
  };
  $('save-round').onclick=()=>saveJson({version:1,design,feedback,history,labels,excluded,ids:comparison.hybrid.ids},'feedback-'+language+'.json');
  $('load-round').onclick=()=>$('round-file').click();
  $('round-file').onchange=async e=>{
    try {
      const data=JSON.parse(await e.target.files[0].text());
      if(data.version!==1 || data.design!==design || !Array.isArray(data.history)) throw Error('Load feedback for the same language, data, filters, terms and seed.');
      const known=new Set();
      const carried={};
      const validate=(items,ids)=>{
        for(const [id,v] of Object.entries(items)) if(!ids.includes(id)||![0,1].includes(v)) throw Error('Invalid relevance label.');
      };
      for(const previous of data.history) {
        const ids=previous.comparison.hybrid.ids;
        if(!Array.isArray(ids)||ids.some(id=>!index.vectors.has(id)||known.has(id)||batch.rows.some(r=>r.group==='control'&&r.id===id))) throw Error('Mismatched feedback IDs.');
        validate(previous.labels,ids);
        ids.forEach(id=>known.add(id));
        Object.assign(carried,previous.labels);
      }
      const next=previewDraw({...drawOptions(),feedback:carried,excluded:[...known]});
      const ids=next.rows.filter(r=>r.group!=='control').map(r=>r.id);
      if(JSON.stringify(data.ids)!==JSON.stringify(ids)) throw Error('The saved feedback uses a different candidate order. Check diversity settings.');
      validate(data.labels,ids);
      history=data.history;feedback=carried;excluded=[...known];labels=data.labels;
      batch=null;
      draw();
    }catch(err){fail(err.message);}
    e.target.value='';
  };
  function audit(id) {
    return {id,dataset:'gagan3012/ppc',config:language,countries:[...new Set([...batch.rows,...extras.values()].map(r=>r.country??ppcProfiles[language].country))],split:'train',windows:pools[language].windows,frame:pools[language].frame,
      strategy:(extras.size?'Mixed selection · base draw ':'')+(batch.options.limit?names[method()]:'Controls only')+' · balance by '+batch.options.strata+' · controls first · '+(review?'reviewed':'unreviewed'),
      rules:batch.options.terms||{indirect:String(ppcRules.indirect),explicit:String(ppcRules.explicit)},minimumTotal:9,minimumPerDimension:2,
      ...batch,comparison,review,manualAdditions:[...extras.values()],learning:batch.semanticIndex?{history,labels}:undefined,keep:keep(),requestedSize:number('size'),name:$('sample-name').value.trim(),selected:[...selected],automatic:ranked.filter(r=>r.chosen || r.group==='control').map(r=>r.id)};
  }
  const submit = $('modal').querySelector('[type=submit]');
  const icon=path=>`<svg aria-hidden="true" width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;
  $('review-nav').querySelector('[data-section=charts]').insertAdjacentHTML('afterbegin',icon('M3 3v14h14 M7 13V9m4 4V4m4 9V7'));
  const steps=document.createElement('div');
  steps.id='sampling-steps';
  steps.setAttribute('role','group');
  steps.setAttribute('aria-label','Sampling steps');
  steps.innerHTML=['Configure','Compare','Select','Confirm'].map((title,i)=>`<button type="button" ${i?'data-section="'+['','compare','list','confirm'][i]+'"':'id="edit-draw"'} disabled><b>${i+1}</b>${title}</button>`).join('');
  $('modal-title').parentElement.append(steps);
  function stepState(current){
    for(const [i,button] of [...steps.children].entries()){
      button.disabled=current===0 ? i===0||submit.disabled||$('sample-settings').inert||(!batch&&i>1)||(i===1&&!keep()) : i===1&&!comparison;
      if(i===current)button.setAttribute('aria-current','step');else button.removeAttribute('aria-current');
      button.classList.toggle('passed',i<current);
    }
  }
  function navigate(next){
    if(!$('sample-settings').hidden){
      if(!root.closest('form').reportValidity()) return;
      draw();
      if(!$('sample-settings').hidden)return;
    }
    if(next==='list') {
      view=$('sample-view').value=selected.size?'chosen':'all';
      section='list';
      renderRows();
    }else showSection(next);
    $('modal').scrollTop=0;
    queueMicrotask(persist);
  }
  steps.onclick=e=>{
    const next=e.target.closest('button')?.dataset.section;
    if(next)navigate(next);
  };
  const counter=document.createElement('button');
  counter.type='button';
  counter.className='outline small';
  counter.id='sample-count';
  counter.setAttribute('aria-controls','review-list');
  counter.setAttribute('aria-live','polite');
  counter.onclick=()=>{
    navigate('list');
    $('sample-list').scrollTop=0;
    $('modal').scrollTop=0;
    $('sample-view').focus({preventScroll:true});
  };
  submit.before(counter);
  const keep = ()=>number('size')-number('controls');
  function settingsStep(editing) {
    if(editing)stepState(0);
    counter.hidden=editing;
    $('sample-settings').hidden = !editing;
    $('sample-name').disabled=editing;
    $('sample-results').hidden = editing;
    $('modal-title').textContent = editing ? (forScreening?'Set up C1 pool':'Set up sample') : 'Review selection';
    submit.textContent = editing ? keep()?'Compare methods →':'Select samples →' : 'Add selection to Setup';
    $('modal').scrollTop = 0;
    fail('');
    // A saved draft applies its own filters immediately after the pool loads.
    if (editing && !(restoring && state.samplingDraft && pool.length)) updatePlan();
  }
  function drawOptions() {
    const terms=method()==='baseline' && $('sample-strategy').value==='legacy' ? null : Object.fromEntries([...$('term-inputs').querySelectorAll('textarea')].map(el=>[el.dataset.theme,el.value]));
    const filters=Object.fromEntries(['country','doc_type','granularity'].map(key=>[key,$('sample-'+key).value]));
    return {language,terms,...filters,...researchOptions(),method:!keep()&&usesVectors(method())?'baseline':method()==='plain'?'hybrid':method(),diversity:method()==='plain'?0:number('diversity'),requireReview:mustReview(),round:history.length+1,feedback:{...feedback},excluded:[...excluded],strata:$('sample-strata').value,house:$('sample-house').value,source:$('sample-source').value,perSpeaker:number('speaker'),from:number('from'),to:number('to'),party:$('sample-party').value,seed:number('seed'),controls:number('controls'),limit:keep() ? number('limit') : 0,perSpeech:number('cap')};
  }
  function previewStats(draw){
    const stats=$('preview-stats'), distribution=$('preview-distribution');
    stats.replaceChildren();distribution.replaceChildren();
    $('preview-mix').replaceChildren();
    if(!draw) return;
    const counts=Object.entries(draw.decades).map(([y,d])=>[y,d.eligible,0]);
    const bins=new Map(counts.map(d=>[d[0],d]));
    for(const r of draw.rows) bins.get(String(Math.floor(Number(r.date.slice(0,4))/10)*10))[2]++;
    stats.innerHTML=[[draw.eligible,'Eligible'],[draw.rows.length,'Drawn'],[draw.rows.filter(r=>r.group==='control').length,'Controls']].map(([n,t])=>`<span><strong>${n.toLocaleString()}</strong>${t}</span>`).join('');
    const available=draw.rows.filter(r=>r.group!=='control').length;
    const controls=draw.rows.length-available;
    $('preview-mix').innerHTML='<strong>Planned assignment · '+number('size')+'</strong><br>'+controls+' controls + '+Math.min(keep(),available)+' of '+available+' candidates available';
    distribution.innerHTML=`<h4>Draw by decade</h4><p class="hint">Share of sentences before manual selection or AI review</p>${shareBars(counts,draw.eligible,draw.rows.length,'Drawn','s')}`;
  }
  function shareBars(counts,total,picked,label,suffix=''){
    const scale=Math.max(.001,...counts.map(([,a,b])=>Math.max(a/(total||1),b/(picked||1))));
    const pct=(n,d)=>d?(100*n/d).toFixed(1)+'%':'—';
    return `<div class="chart-key"><span>Eligible</span><span>${label}</span></div><div class="share-bars">${counts.map(([key,a,b])=>`<div title="${a} eligible · ${b} ${label.toLowerCase()}"><span>${h(key)}${suffix}</span><span class="bar-pair"><i style="width:${100*a/(total||1)/scale}%"></i><i style="width:${100*b/(picked||1)/scale}%"></i></span><span>${pct(a,total)} → ${pct(b,picked)}</span></div>`).join('')}</div>`;
  }
  for(const button of root.querySelectorAll('[data-method]')) button.onclick=()=>{
    $('sample-method-select').value=button.dataset.method;
    updatePlan();
  };
  function updatePlan() {
    $('sample-strategy').parentElement.hidden=method()!=='baseline' || !keep();
    researchFields();
    $('query-help').hidden=!isHybrid()||['coverage','ordered','qmac'].includes(method());
    $('sample-llm').disabled=!keep();
    previewStats(null);
    for(const button of root.querySelectorAll('[data-method]')){
      button.disabled=!keep()||$('sample-method-select').querySelector('[value="'+button.dataset.method+'"]').disabled;
      button.setAttribute('aria-pressed',!!keep()&&button.dataset.method===method());
    }
    $('method-preview').dataset.kind=method();
    $('method-preview').innerHTML=keep()?'<h4>'+names[method()]+'</h4>'+methodDiagram(method()):'<p>Only random controls will be drawn.</p>';
    $('review-help').textContent=!keep()?'Controls skip review.':!mustReview()?'Select sentences manually. AI review is optional under AI review & tools.':
      cloud?.reviewPpc || document.querySelector('meta[name="local-review"]')?'Run a paid OpenAI review or import ratings in the next step.':'Import ratings on the next screen, or uncheck to choose sentences yourself.';
    const fields=['country','doc_type','granularity','source','house','party'];
    const filtered=fields.filter(key=>$('sample-'+key).value);
    const balance=$('sample-strata').selectedOptions[0].textContent;
    $('filter-summary').textContent=[$('sample-from').value+'–'+$('sample-to').value,balance,filtered.length?countLabel(filtered.length,'filter'):'',number('cap')+'/record',number('speaker')?number('speaker')+'/speaker':''].filter(Boolean).join(' · ');
    $('search-summary').textContent='Seed '+$('sample-seed').value+(method()==='hybrid'&&keep()?' · Diversity '+number('diversity'):'');
    $('sample-mix').hidden=true;
    $('sample-terms').hidden =method()==='baseline' && $('sample-strategy').value==='legacy' || keep()===0;
    $('legacy-patterns').hidden = isHybrid() || $('sample-strategy').value!=='legacy';
    const controls = number('controls'), size = number('size');
    $('sample-limit').disabled = keep()===0;
    $('sample-method-select').disabled=keep()===0;
    const limit = keep()===0 ? 0 : number('limit');
    const problem = isHybrid() && (number('diversity')<0 || number('diversity')>0.9) ? 'Choose a diversity weight between 0 and 0.9.' : number('from')>number('to') ? 'Start year must come before or match the end year.'
      : size<1 || size>500 || controls<0 || controls>size ? 'Choose 1–500 sentences. Controls cannot exceed the total.'
      : limit<keep() ? 'Review at least '+keep()+' candidates to fill this assignment.'
      : limit+controls>500 ? 'Draw up to 500 controls and candidates combined.'
      : '';
    $('sample-plan').textContent = problem;
    $('sample-plan').classList.add('plan-warning');
    submit.disabled = Boolean(problem);
    submit.textContent=keep()?'Compare methods →':'Select samples →';
    stepState(0);
    $('sample-breakdown').replaceChildren();
    if (!pool.length) {submit.disabled=true;stepState(0);$('sample-plan').textContent=cloud?.ppcIndex?'Retry the Supabase download above or choose another language.':'Open Corpus data to load PPC rows for this language.';return;}
    if (problem) {$('solve-research').hidden=true;return;}
    try {
      const options=drawOptions();
      if(heavy(options.method)&&!findAnswer(options)){
        submit.disabled=true;stepState(0);
        if(options.method==='qmac'&&!localResearch){
          $('sample-plan').textContent='These settings differ from the saved QMAC draw. Choose one of the eight available methods to continue.';
          return;
        }
        const {rows}=eligiblePpc(pool,options);
        $('preview-stats').innerHTML='<span><strong>'+rows.length.toLocaleString()+'</strong>Eligible</span><span><strong>'+limit+'</strong>Requested</span><span><strong>'+controls+'</strong>Controls</span>';
        $('research-summary').textContent='Run selection to preview this configuration and include it in comparison.';
        $('sample-plan').textContent='Run '+names[method()]+' above to prepare candidates.';
        return;
      }
      const preview = previewDraw(options);
      $('research-summary').textContent=describeResearch(preview);
      previewStats(preview);
      const targets = preview.rows.filter(r=>r.group!=='control').length;
      const actual = preview.rows.length-targets;
      const short = actual<controls || targets<limit;
      $('sample-mix').hidden=false;
      $('sample-mix').firstElementChild.style.width=(controls/size*100)+'%';
      $('sample-plan').classList.toggle('plan-warning',short);
      $('sample-plan').innerHTML='<strong>'+size+' sentences</strong><span>'+countLabel(controls,'random control')+(keep()?' + '+keep()+' chosen from '+countLabel(limit,'candidate'):'')+'</span>';
      if(short) $('sample-plan').insertAdjacentHTML('beforeend','<small>Available: '+actual+' controls and '+targets+' candidates. Widen the filters or lower the counts.</small>');
      submit.disabled = !preview.rows.length || (keep()>0 && !targets);
      stepState(0);
      $('sample-breakdown').innerHTML = `<p>${preview.matched.toLocaleString()} sentences matched the filters. We removed ${preview.matched-preview.eligible} duplicates. The table shows the draw before model review.</p>
        <div class="draw-table"><table><thead><tr><th>Decade</th><th>Eligible</th><th>Controls</th><th>Candidates</th></tr></thead>
        <tbody>${Object.entries(preview.decades).map(([year,d])=>`<tr><td>${year}s</td><td>${d.eligible}</td><td>${d.control}</td><td>${preview.rows.filter(r=>r.group!=='control'&&Math.floor(Number(r.date.slice(0,4))/10)*10===Number(year)).length}</td></tr>`).join('')}</tbody></table></div>
        <p>PPC ${language}/train · ${pools[language].frame ? 'all shards · first-stage seed '+pools[language].frame.seed+' · revision '+h(pools[language].frame.revision.slice(0,10)) : '50 rows per window · offsets '+(pools[language].windows.join(', ')||'bundled sentence CSV')}</p>
        ${limit && method()!=='random'?`<p>Matches may overlap. ${preview.semanticIndex?'Semantic selection scores the eligible pool. Matches and quotas describe the lexical baseline.':'Counts exclude controls and rows at their limit.'}</p>
        <div class="draw-table"><table><thead><tr><th>Category</th><th>Matches</th><th>Quota</th><th>Drawn</th></tr></thead><tbody>
        ${Object.keys(preview.quota).map(k=>`<tr><td>${ppcThemes[k]}</td><td>${preview.availability[k]}</td><td>${preview.quota[k]}</td><td>${preview.rows.filter(r=>r.group===k).length}</td></tr>`).join('')}</tbody></table></div>`:''}`;
    } catch (e) {submit.disabled=true;stepState(0);$('sample-plan').textContent=e.message;}
  }
  let previewTimer;
  $('sample-settings').oninput = event=>{
    clearTimeout(previewTimer);
    if(['sample-lang','pool-mode'].includes(event.target.id)) return;
    if(['sample-size','sample-controls'].includes(event.target.id) && event.target.value && number('size')>=1 && number('size')<=500) {
      if(event.target.id==='sample-size' && number('controls')>number('size')) $('sample-controls').value=number('size');
      if(keep()>0) $('sample-limit').value=Math.min(500-number('controls'),Math.max(keep(),number('limit')));
    }
    if(event.target.matches('textarea,input[type=number]')) {
      previewTimer=setTimeout(()=>{if($('sample-settings')?.isConnected && !$('sample-settings').hidden) updatePlan();},200);
    } else updatePlan();
  };
  $('new-seed').onclick = ()=>{
    $('sample-seed').value = crypto.getRandomValues(new Uint32Array(1))[0];
    updatePlan();
  };
  $('edit-draw').onclick = ()=>{
    if($('sample-settings').hidden){drafts[method()]={review,ranked,selected,labels,view,extras,message:$('review-method').textContent};
    settingsStep(true);queueMicrotask(persist);}
  };
  $('sampler').addEventListener('invalid',event=>{
    for(let el=event.target.parentElement;el;el=el.parentElement) if(el.tagName==='DETAILS') el.open=true;
  },true);
  function updatePool() {
    const years = pool.map(r=>Number(r.date.slice(0,4))).filter(Boolean);
    $('sample-from').value = years.length ? Math.min(...years) : 1949;
    $('sample-to').value = years.length ? Math.max(...years) : new Date().getFullYear();
    $('pool-count').textContent = 'PPC · '+pool.length.toLocaleString()+' sentences in this pool';
    const frame=pools[language].frame;
    if(frame) $('pool-count').textContent=pool.length.toLocaleString()+' sentences from '+frame.rows.toLocaleString()+' records';
    $('corpus-description').textContent=frame ? frame.rows.toLocaleString()+' rows scanned across all '+frame.shards+' files. The first stage draws dated records per file with up to '+(frame.request?.cap||1)+' sentence(s) per record. Your filters apply to the '+pool.length.toLocaleString()+' sentences.'+(cloud?.ppcIndex?' Loaded from Supabase.':'') : 'Limited PPC rows. Refresh replaces the pool for this session.';
    $('corpus-filters').hidden=!frame;
    $('sample-cap').max=frame ? frame.request?.cap||1 : 500;
    if(frame) $('sample-cap').value=frame.request?.cap||1;
    for(const key of ['source','house','country','doc_type','granularity']) $('sample-'+key).innerHTML='<option value="">All</option>'+[...new Set(pool.map(r=>r[key]??(language==='de'&&key==='house'?'Bundestag':'')).filter(Boolean))].sort().map(v=>'<option>'+h(v)+'</option>').join('');
    $('sample-party').innerHTML = '<option value="">All parties</option>'+[...new Set(pool.map(r=>r.party).filter(Boolean))].sort().map(p=>'<option>'+h(p)+'</option>').join('');
    settingsStep(true);
  }
  function draw() {
    try {
      if ($('sample-settings').inert) return;
      clearTimeout(previewTimer);
      if (!$('sample-settings').hidden) {
        updatePlan();
        if (submit.disabled) return;
      }
      let options = drawOptions();
      const nextDesign=learningDesign(options);
      if(design && nextDesign!==design) {
        if ((history.length||Object.keys(labels).length) && !confirm('Changing the sampling design clears this feedback session. Continue?')) return;
        clearLearning();
        options=drawOptions();
      }
      design=nextDesign;
      const same = batch && JSON.stringify(batch.options)===JSON.stringify(options) && batch.requested===number('size');
      if (same && (!comparison || comparison.active===method())) {settingsStep(false);renderRows();return;}
      batch = {...previewDraw(options),requested:number('size')};
      prepareComparison(options);
      if (!batch.rows.length) {batch=null;return fail('No matches. Broaden the date range or choose another party.');}
      settingsStep(false);
      const controls = batch.rows.filter(r=>r.group==='control').length;
      const total = batch.rows.length-controls;
      $('model-panel').hidden = !total;
      $('quality-title').textContent=mustReview()?'AI review for this assignment':'Optional AI review';
      $('ranking-plan').textContent = 'We keep the '+countLabel(controls,'control')+' outside review. From '+countLabel(total,'candidate')+', select up to '+keep()+' that give annotators enough evidence to judge the wording. The model does not assign bias labels.';
      $('draw-count').textContent = ppcProfiles[language].name+' · '+(keep()?names[method()]:'Controls only')+' · '+batch.eligible.toLocaleString()+' eligible';
      review = null;
      ranked = batch.rows;
      view = $('sample-view').value = 'all';
      if (!mustReview()) ranked=ranked.map((r,i)=>({...r,chosen:i<controls+keep()}));
      selected = new Set(ranked.filter(r=>r.group==='control'||r.chosen).map(r=>r.id));
      const shortfall = controls < options.controls || total < options.limit;
      $('review-method').textContent = (shortfall ? 'Fewer matches than requested under the current filters and speech limit. ' : '') +
        (total ? 'Run or import a review to select candidates.' : 'No candidates matched. Try a wider date range or fewer controls.');
      if (!mustReview()) $('review-method').textContent='Initial selection follows retrieval order. You can optionally rerank or adjust the selection manually.';
      extras=new Map();
      const saved=drafts[method()];
      if(!saved && Object.keys(drafts).length) labels={};
      if(saved) {
        ({review,ranked,selected,labels,view,extras}=saved);
        $('sample-view').value=view;
        $('review-method').textContent=saved.message;
      }
      $('sample-list').scrollTop=0;
      if (!total && keep()) fail('No targeted candidates matched. Use Configure to widen the search or reduce controls.');
      renderRows();
    } catch(e) { fail(e.message); }
  }
  function renderRows() {
    queueMicrotask(persist);
    const controls = ranked.filter(r=>r.group==='control' && selected.has(r.id)).length;
    compare();
    const pending = mustReview() && !review;
    counter.innerHTML=icon('M2 7h16l-2 10H4zM6 7l4-5 4 5M8 11v3m4-3v3')+'Basket · '+selected.size+' / '+number('size')+' selected · '+controls+' controls + '+(selected.size-controls)+' candidates'+(extras.size?' · Mixed draw':'');
    $('sample-list').innerHTML = allRows().filter(r=>view==='all'||r.group===view||(view==='chosen'&&selected.has(r.id))||(view==='excluded'&&!selected.has(r.id))).map(r=>`
      <article><label><input type="checkbox" data-pick="${h(r.id)}" ${selected.has(r.id)?'checked':''} ${pending&&r.group!=='control'?'disabled':''}>
        <span><small>${h(r.date)} · ${h(r.party||r.speaker||r.source)} · ${h(sampleOrigin(r))} ${r.addedFrom?' · Added from '+names[r.addedFrom]:''} ${r.rating?' · '+r.score+'/12 · '+h(r.explanation):''}</small>
        <span lang="${language}">${h(r.text)}</span></span></label>
        ${['coverage','ordered','qmac'].includes(r.retrieval?.objective)?`<div class="hint">${rationale(r.retrieval.objective,r)}</div>`:r.retrieval&&!r.addedFrom?`<div class="hint">Retrieval #${r.retrieval.rank} · ${r.retrieval.objective==='dpp'?rationale('dpp',r):h(r.retrieval.acquisition)} · ${h(ppcThemes[r.retrieval.topic])} similarity ${r.retrieval.semantic.toFixed(2)}${r.retrieval.probability==null?'':' · relevance estimate '+r.retrieval.probability.toFixed(2)}</div>
          <select aria-label="Human relevance for candidate ${r.retrieval.rank}" data-feedback="${h(r.id)}"><option value="">Unjudged</option><option value="1" ${labels[r.id]===1?'selected':''}>Relevant</option><option value="0" ${labels[r.id]===0?'selected':''}>Other</option></select>`:''}
        ${r.rating?`<div class="hint">${h(r.rating.reason)} · Evidence ${r.rating.evidence} / Context ${r.rating.context} / Value ${r.rating.utility}</div>`:''}
        <details><summary>Context &amp; source</summary><p lang="${language}">${h(r.before)} <strong>${h(r.text)}</strong> ${h(r.after)}</p><small>${h(r.speaker)} · ${h(r.id)} · PPC row ${h(r.row)}</small></details></article>`).join('') || '<p>No matching sentences.</p>';
  }
  function apply(result) {
    const ordered = rankedPpc(batch,result,keep());
    ordered.forEach((r,i)=>{
      const v = r.rating;
      r.explanation = !v.accept ? 'Reviewer declined' : Math.min(v.evidence,v.context,v.utility)<2 ? 'A score was below 2' : r.score<9 ? 'Total below 9' :
        'Rank '+(i+1)+(r.chosen?' · Automatically selected':' · Passed, outside the requested count');
    });
    extras.clear();
    ranked = [...ordered,...batch.rows.filter(r=>r.group==='control')];
    review = result;
    section='list';
    view=$('sample-view').value='chosen';
    selected = new Set(ranked.filter(r=>r.group==='control'||r.chosen).map(r=>r.id));
    $('review-method').textContent = result.model+' · '+ordered.filter(r=>r.qualified).length+' of '+ordered.length+' candidates passed. Review the automatic picks and adjust the checkboxes as needed.';
    fail('');
    renderRows();
  }
  $('sample-list').onchange = ({target:t})=>{
    if (t.dataset.feedback) return markFeedback(t.dataset.feedback,t.value);
    if (!t.dataset.pick) return;
    if(togglePick(allRows().find(r=>r.id===t.dataset.pick),t.checked)===false) t.checked=!t.checked;
  };
  $('clear-candidates').onclick=()=>{
    extras.clear();
    selected=new Set(ranked.filter(r=>r.group==='control'&&selected.has(r.id)).map(r=>r.id));
    renderRows();
  };
  $('restore-picks').onclick=()=>{
    extras.clear();
    selected=new Set(ranked.filter(r=>r.group==='control'||r.chosen).map(r=>r.id));
    renderRows();
  };
  $('sample-view').onchange = e=>{view=e.target.value;renderRows();};
  $('sample-audit').onclick = ()=>saveJson(audit(null),'sampling-audit.json');
  $('prepare-screening').onclick=()=>{
    if(mustReview()||!keep()||!drawOptions().terms){
      fail('Use a candidate draw with the multilingual search rules and turn off mandatory AI review for C1.');
      $('sample-error').scrollIntoView({block:'nearest'});
      return;
    }
    navigate('tools');
    if(!$('sample-settings').hidden){
      $('sample-plan').scrollIntoView({block:'center'});
      return;
    }
    $('screening-add').focus();
  };
  $('method-compare').addEventListener('click',e=>{
    if(e.target.id==='open-screening'){
      navigate('tools');
      $('screening-add').focus();
    }
  });
  $('screening-add').onclick=()=>{
    if(!comparison||mustReview())return;
    const {rows,key}=screeningPool(draws,batch.options.seed);
    const id=crypto.randomUUID();
    const item={id,title:ppcProfiles[language].name+' · C1 screening',source:'PPC · '+language+'/train',
      ...csvSamples([['text','context_before','context_after','speaker','party','date','candidate_id','language','country','house','ppc_source'],
        ...rows.map(r=>[r.text,r.before||'',r.after||'',r.speaker||'',r.party||'',r.date,r.id,language,r.country||'',r.house||'',r.source||''])],0),
      samplingAudit:{id,config:language,dataset:'gagan3012/ppc',frame:pools[language].frame,digest:indexes[language]?.digest,
        screening:{...key,names,language},strategy:'C1 pooled draws before review',
        options:Object.fromEntries(Object.entries(draws).map(([k,d])=>[k,d.options]))}};
    if(item.sampleUnits.length!==key.ids.length)return fail('Some samples are empty. Check the source before screening.');
    persist();
    state.passages.push(item);
    save();
    modal.close();
    selectPassage(id);
    assignmentStatus('C1 pool ready. Create an assignment for each annotator using this passage.');
  };
  $('save-batch').onclick = ()=>saveJson(batch,'batch.json');
  $('load-review').onclick = ()=>$('review-file').click();
  $('review-file').onchange = async ({target})=>{
    try {apply(JSON.parse(await target.files[0].text()));} catch(e){fail(e.message);}
    target.value='';
  };

  async function run(work) {
    const form = root.closest('form');
    const controls = [...form.querySelectorAll('button,input,select')].filter(el=>!el.disabled);
    controls.forEach(el=>el.disabled=true);
    try { await work(); } catch(e) {if(root.isConnected)fail(e.message);}
    finally {
      controls.forEach(el=>el.disabled=false);
      if (root.isConnected) {
        if ($('sample-settings').hidden) renderRows(); else updatePlan();
      }
    }
  }
  $('fetch-ppc').onclick = ()=>run(async()=>{
    const inputs=$('sample-offsets').value.split(',').map(s=>s.trim());
    const windows=inputs.map(Number);
    if (windows.length>30 || inputs.some(s=>!/^\d+$/.test(s)) || windows.some((n,i)=>!Number.isSafeInteger(n)||windows.slice(0,i).some(prev=>Math.abs(prev-n)<50)))
      throw Error('Enter 1–30 non-overlapping starting rows at least 50 apart.');
    const fresh=await loadPpc(language,offset=>{if(root.isConnected)fail('Loading PPC window '+(windows.indexOf(offset)+1)+' of '+windows.length+'…');});
    if(root.isConnected){pools[language]={pool:fresh,windows};pool=fresh;delete indexes[language];index=null;clearLearning();$('sample-method-select').value='baseline';vectorOptions(false);updatePool();}
  });
  if (document.querySelector('meta[name="local-review"]')) {
    $('corpus-redraw').hidden=false;
    $('corpus-tools').hidden=false;
    $('run-corpus').onclick=()=>run(async()=>{
      const request={language,seed:+$('corpus-seed').value,budget:+$('corpus-budget').value,cap:+$('corpus-cap').value};
      for(const field of ['from','to','country','doc_type','granularity','source','house','party']) request[field]=$('sample-'+field).value;
      $('corpus-progress').textContent='Scanning local records and indexing eligible sentences…';
      try {
        const response=await fetch('/draw',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(request)});
        const data=await response.json();
        if(!root.isConnected) return;
        if(!response.ok) throw Error(data.error);
        pools[language]={pool:data.pool,windows:[],frame:data.frame};
        indexes[language]=data.index;
        switchLanguage();
        $('corpus-progress').textContent='Indexed '+data.pool.length.toLocaleString()+' sentences. This draw is available for this session.';
      } catch(error) {if(root.isConnected) $('corpus-progress').textContent=error.message;}
    });
  }
  if(cloud?.ppcIndex) $('row-windows').hidden=true;
  if(cloud?.reviewPpc || document.querySelector('meta[name="local-review"]')){
    $('rank-ppc').hidden=false;
    $('rank-ppc').textContent='Run AI review';
    if(cloud?.reviewPpc) $('rank-ppc').insertAdjacentHTML('beforebegin','<p class="hint">Completed batches are saved privately in Supabase. Matching ratings are reused. New requests may incur OpenAI charges.</p>');
    $('rank-ppc').onclick=()=>run(async()=>{
      const count = batch.rows.filter(r=>r.group!=='control').length;
      if (!count || !confirm('Review '+count+' candidates? Unrated batches send text, dates and context to OpenAI and may incur charges. This replaces manual picks.')) return;
      if(cloud?.reviewPpc){
        const rows=batch.rows.filter(r=>r.group!=='control').map(({id,text,date,before,after})=>({id,text,date,before:before||'',after:after||''}));
        const controller=new AbortController();
        const dialog=root.closest('dialog');
        const cancel=()=>controller.abort();
        dialog.addEventListener('close',cancel,{once:true});
        try{
          const result=await cloud.reviewPpc(language,rows,(first,last)=>{
            $('review-method').textContent='Reviewing '+first+'–'+last+' of '+count+' candidates…';
          },controller.signal);
          if(root.isConnected && dialog.open) apply(result);
        }catch(error){
          if(root.isConnected && dialog.open) $('review-method').textContent=error.message;
        }finally{dialog.removeEventListener('close',cancel);}
        return;
      }
      fail('Reviewing candidates…');
      const response = await fetch('/rank',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(batch)});
      const data = await response.json();
      if (!response.ok) throw Error(data.error);
      if(root.isConnected) apply(data);
    });
  }
  function switchLanguage(){
    clearLearning();
    index=null;
    language=$('sample-lang').value;
    vectorOptions(Boolean(indexes[language]));
    $('sample-method-select').value=indexes[language]?'hybrid':'baseline';
    $('query-list').innerHTML=(indexes[language]?.queries||[]).map(q=>'<li>'+h(q)+'</li>').join('');
    const profile=ppcProfiles[language];
    pools[language] ??= JSON.parse($('pilot-'+language)?.textContent||'null') || {pool:[],windows:[]};
    $('sample-offsets').value=(pools[language].windows.length?pools[language].windows:profile.windows).join(', ');
    pool=pools[language].pool;
    batch=null;
    $('sample-name').value=profile.name+' · PPC discourse';
    $('sample-strategy').value='broad';
    $('sample-strategy').querySelector('[value="legacy"]').disabled=language!=='de'||Boolean(pools[language].frame);
    $('term-inputs').innerHTML=Object.entries(ppcThemes).map(([key,label],i)=>`<label class="field">${label}<textarea rows="2" maxlength="1000" data-theme="${key}">${h(profile.terms[i]||'')}</textarea></label>`).join('');
    updatePool();
  }
  const originalPools={...pools},originalIndexes={...indexes};
  let loadId=0;
  async function unpackExpanded(encoded){
    const raw=atob(encoded);
    const bytes=new Uint8Array(raw.length);
    for(let i=0;i<raw.length;i++) bytes[i]=raw.charCodeAt(i);
    return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
  }
  async function loadLanguage(){
    const lang=$('sample-lang').value;
    const ticket=++loadId;
    const status=$('index-load');
    status.hidden=true;
    const expanded=$('pool-mode').value==='expanded';
    const local=$('pilot-large-'+lang);
    $('pool-mode-label').hidden=!cloud?.ppcPool&&!local;
    if(!expanded&&!cloud?.ppcIndex){
      if(originalPools[lang]) pools[lang]=originalPools[lang]; else delete pools[lang];
      indexes[lang]=originalIndexes[lang];
      return switchLanguage();
    }
    status.hidden=false;
    status.textContent='Loading '+ppcProfiles[lang].name+' '+(expanded?'expanded pool':'semantic index')+'…';
    const settings=$('sample-settings');
    settings.inert=true;stepState(0);
    submit.disabled=true;
    try {
      const {pool:rows,index:record,frame}=expanded?
        (cloud?.ppcPool?await cloud.ppcPool(lang):await unpackExpanded(local.textContent)):
        await cloud.ppcIndex(lang);
      if(!root.isConnected || ticket!==loadId) return;
      pools[lang]={pool:rows,windows:[],frame};
      indexes[lang]=record;
      status.hidden=true;
    } catch {
      if(!root.isConnected || ticket!==loadId) return;
      pools[lang]={pool:[],windows:[]};delete indexes[lang];
      status.innerHTML='Could not load this pool. <button type="button" class="outline small">Retry</button>';
      status.querySelector('button').onclick=loadLanguage;
    } finally {
      if(root.isConnected && ticket===loadId) {
        settings.inert=false;
        switchLanguage();
      }
    }
  }
  let restoring=true,completed=false;
  const modal=root.closest('dialog');
  const closeButton=modal.querySelector('.icon');
  closeButton.className='outline small setup-back';
  closeButton.textContent='Back to Setup';
  closeButton.setAttribute('aria-label','Back to Setup');
  const draftStatus=document.createElement('span');
  draftStatus.id='draft-status';
  draftStatus.setAttribute('role','status');
  closeButton.before(draftStatus);
  const savedObserver=new MutationObserver(()=>{draftStatus.textContent=$('saved').textContent;});
  savedObserver.observe($('saved'),{childList:true,subtree:true,characterData:true});
  if(state.samplingDraft) draftStatus.textContent='Resuming draft';

  const draftFields=()=>[...root.querySelectorAll('#sample-settings input[id],#sample-settings select[id],#quality-json,#sample-name,#sample-schema')];
  const packDraft=d=>({selected:[...d.selected],labels:d.labels,view:d.view,review:d.review,
    extras:[...d.extras.values()].map(r=>[r.id,r.addedFrom])});
  function persist(){
    if(job||restoring||completed||!root.isConnected||!pool.length||$('sample-settings').inert) return;
    const fields=Object.fromEntries(draftFields().map(el=>[el.id,el.type==='checkbox'?el.checked:el.value]));
    const terms=Object.fromEntries([...root.querySelectorAll('[data-theme]')].map(el=>[el.dataset.theme,el.value]));
    const editing=!$('sample-settings').hidden;
    const results=batch&&(!editing||(batch.requested===number('size')&&JSON.stringify(batch.options)===JSON.stringify(drawOptions())));
    const current=results?{...drafts,[method()]:{selected,labels,view,review,extras}}:{};
    const nextDraft={editing,fields,terms,solutions,digest:indexes[language]?.digest||pools[language].frame?.digest,section,page,pair,uniqueOnly,dimension,
      history,feedback,excluded,methods:Object.fromEntries(Object.entries(current).map(([k,d])=>[k,packDraft(d)]))};
    if(JSON.stringify(state.samplingDraft)===JSON.stringify(nextDraft)) return;
    state.samplingDraft=structuredClone(nextDraft);
    save();
  }
  function restoreDraft(d){
    if(!d||!pool.length) return;
    for(const el of draftFields()){
      if(!Object.hasOwn(d.fields,el.id)) continue;
      const v=d.fields[el.id];
      if(el.type==='checkbox') el.checked=v;
      else if(el.tagName!=='SELECT'||[...el.options].some(o=>!o.disabled&&o.value===v)) el.value=v;
    }
    for(const el of root.querySelectorAll('[data-theme]')) el.value=d.terms[el.dataset.theme]??el.value;
    if(d.digest!==(indexes[language]?.digest||pools[language].frame?.digest) || !d.digest){
      updatePlan();
      fail('The indexed pool changed or is unavailable. Check your saved settings before drawing again.');
      return;
    }
    history=d.history;feedback=d.feedback;excluded=d.excluded;solutions=d.solutions||{};
    updatePlan();
    if(!d.methods[method()]||submit.disabled) return;
    draw();
    if(!batch) return;
    const restored={};
    for(const [k,saved] of Object.entries(d.methods)){
      const drawData=draws[k], controls=drawData.rows.filter(r=>r.group==='control');
      const rows=saved.review?[...rankedPpc(drawData,saved.review,keep()),...controls]:
        drawData.rows.map((r,i)=>({...r,chosen:r.group==='control'||(!mustReview()&&i<controls.length+keep())}));
      restored[k]={ranked:rows,review:saved.review,labels:saved.labels,selected:new Set(saved.selected),
        extras:new Map(),view:saved.view,message:saved.review?'Saved review · '+saved.review.model:$('review-method').textContent};
    }
    for(const [k,saved] of Object.entries(d.methods)){
      const dest=restored[k];
      for(const [id,source] of saved.extras){
        const row=(restored[source]?.ranked||draws[source].rows).find(r=>r.id===id);
        if(!row) throw Error('Selection changed');
        dest.extras.set(id,{...row,addedFrom:source,reviewModel:restored[source]?.review?.model});
      }
      const valid=new Set([...dest.ranked.map(r=>r.id),...dest.extras.keys()]);
      if(saved.selected.some(id=>!valid.has(id))) throw Error('Selection changed');
    }
    drafts=restored;
    ({ranked,review,selected,labels,view,extras}=drafts[method()]);
    $('sample-view').value=view;
    $('review-method').textContent=drafts[method()].message;
    section=d.section;page=d.page;pair.splice(0,2,...d.pair);uniqueOnly=d.uniqueOnly;dimension=d.dimension;
    renderRows();
    if(d.editing) settingsStep(true);
  }
  root.addEventListener('input',persist);
  root.addEventListener('change',persist);
  root.addEventListener('click',()=>queueMicrotask(persist));
  modal.addEventListener('close',()=>{
    persist();
    savedObserver.disconnect();
    if(isSetupData()) window.history.replaceState(null,'',samplePageUrl(false));
  },{once:true});
  $('pool-mode').onchange=$('sample-lang').onchange=async()=>{await loadLanguage();persist();};
  const resume=state.samplingDraft;
  if(resume){$('sample-lang').value=resume.fields['sample-lang'];$('pool-mode').value=resume.fields['pool-mode']||'indexed';}
  loadLanguage().then(()=>{
    if(!root.isConnected||!modal.open)return;
    try {restoreDraft(resume); if(resume && pool.length) draftStatus.textContent='Draft restored';}
    catch {clearLearning();settingsStep(true);fail('The saved draw could not be restored. Check settings and draw again.');}
    finally {
      restoring=false;
      if(forScreening&&$('sample-settings').hidden)$('edit-draw').click();
    }
  });

}
function extendInference(definition,retired=[]) {
  const categories = [...definition.categories];
  const ids = new Set([...categories.map(c=>c.id),...(retired||[]).map(l=>l.section)]);
  for (const item of inferencePilot) {
    const prefix='wp3.'+item[2]+'.';
    if (categories.some(c=>c.labels.some(l=>l.code.startsWith(prefix)))) continue;
    const chapter=item[2]==='reference'?'1.':'2.';
    let n=1;
    while(ids.has(chapter+n)) n++;
    ids.add(chapter+n);
    categories.push(pilotCategory(item,chapter+n));
  }
  return parseSchema({...definition,categories,version:categories.length===definition.categories.length?definition.version:definition.version.slice(0,36)+'+implicit-v1'});
}
