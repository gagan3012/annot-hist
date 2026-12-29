// Organizer-only, loaded on demand. Keep responses out of the benchmark and exports.
function openSamplingDashboard(){
  if(assignment)return;
  const auto=benchmarkRows(benchmarkCsv);
  const languages=Object.keys(assignmentLanguages),methods=Object.keys(dashboardMethods);
  const metrics={
    clusterCoverage:['Cluster coverage','percent','Share of 32 semantic clusters represented. Higher means broader coverage.'],
    ild:['Intra-list diversity','decimal','One minus mean pairwise cosine similarity. Higher means less similar sentences.'],
    vendi:['Vendi score','number','Effective number of distinct examples among 38 candidates.'],
    linearMMD:['Linear MMD','decimal','Distance to the eligible embedding centroid. Lower means closer.'],
    distinct2:['Distinct bigrams','percent','Unique word pairs divided by all adjacent word pairs.'],
    seedJaccard:['Seed overlap','percent','Average Jaccard similarity across 435 pairs of draws. Higher means more repeated candidates.'],
    decadeJSD:['Decade divergence','decimal','Jensen–Shannon divergence from the eligible decade distribution. Lower means closer.'],
    partyJSD:['Party divergence','decimal','Jensen–Shannon divergence from eligible party frequencies, including missing affiliations.'],
    noCue:['No lexical cue','percent','Share with no matching lexical rule. This does not establish implicit bias.'],
    nearPairRate:['Near duplicates','rare','Share of sentence pairs with cosine similarity of at least 0.80.'],
    speakers:['Named speakers','number','Mean number of distinct named speakers per draw.'],
    ms:['Selection time','time','Mean seconds on the benchmark machine. Five languages ran concurrently.']
  };
  const options=items=>Object.entries(items).map(([k,v])=>`<option value="${k}">${h(Array.isArray(v)?v[0]:v)}</option>`).join('');
  dialog('Sampling evaluation dashboard',`<section id="sampling-eval">
    <div class="ev-toolbar">
      <div id="ev-languages" class="ev-tabs" role="group" aria-label="Benchmark and C1 language">
        ${Object.entries({macro:'All languages',...assignmentLanguages}).map(([k,label])=>`<button type="button" data-lang="${k}">${h(label)}</button>`).join('')}
      </div>
      <div class="object-tabs"><button type="button" class="outline small" id="ev-reload">Refresh C1</button><button type="button" class="primary small" id="ev-export">Export CSV</button></div>
    </div>
    <div id="ev-stats"></div>
    <section class="panel ev-comparison">
      <div class="ev-controls">
        <label class="field">C1 assignment<select id="ev-source"><option value="">All matching assignments</option></select></label>
        <label class="field ev-auto">Automatic metric<select id="ev-metric">${options(metrics)}</select></label>
        <label class="field ev-human">C1 outcome<select id="ev-outcome">${options(dashboardOutcomes)}</select></label>
      </div>
      <div class="ev-meta"><p id="ev-status" class="hint" role="status"></p>
        <label class="check-field"><input type="checkbox" id="ev-partial">Include partial results</label></div>
      <div id="ev-bars"></div>
      <div id="ev-note" class="hint"></div>
    </section>
    <section class="panel ev-comparison" id="ev-ia">
      <div class="ev-toolbar"><h3>Inter-annotator agreement</h3>
        <button type="button" id="ia-export" class="outline small">Export agreement CSV</button></div>
      <div class="ev-controls">
        <label class="field">Screening pool and protocol<select id="ia-group"></select></label>
        <label class="field">Items to compare<select id="ia-method"></select></label>
      </div>
      <p class="hint" id="ia-status" role="status"></p>
      <div id="ia-results"></div>
      <details class="ev-guide"><summary>Which ratings count?</summary>
        <p id="ia-criteria"></p>
        <p>Each item needs saved answers from two or more reviewers. Unfinished lists count here even when partial yield is off. Selecting an assignment compares it with all copies of the same pool, iteration and criteria. All items includes controls and counts shared sentences once.</p>
        <p>Matching emails or offline IDs count once per item. Conflicting repeat answers are excluded. Without an identifier each copy counts as a distinct reviewer. Give each person one private link per pool.</p>
        <p>Pairwise agreement counts matching pairs. Nominal Krippendorff’s α adjusts for chance and allows missing ratings. A value of 1 indicates perfect agreement, 0 indicates chance-level agreement and negative values indicate more disagreement than expected. A constant answer has undefined α.</p>
      </details>
    </section>
    <section class="panel ev-heat">
      <div class="ev-toolbar"><h3>Across languages</h3><div id="ev-mode" class="ev-tabs" role="group" aria-label="Heatmap source">
        <button type="button" data-mode="auto">Automatic</button><button type="button" data-mode="c1">C1 outcomes</button><button type="button" data-mode="progress">C1 completion</button>
      </div></div>
      <div id="ev-matrix"></div>
    </section>
    <details class="panel ev-guide"><summary>How to interpret these results</summary>
      <p>The automatic benchmark uses the expanded PPC pools, 30 seeds per language, decade balancing and 38 candidates per method. Four shared controls are excluded. Adaptive diversification returned the same candidates as Hybrid at the tested threshold of 2.</p>
      <p>C1 shows saved judgments from matching blinded pools in this workspace. A shared sentence contributes to each method that retrieved it. Each annotator contributes independently. The progress total counts each assigned sentence once per assignment, including controls.</p>
      <p>By default a method enters the outcome chart when all its candidates in a pool have saved answers. Include partial results to count saved answers from unfinished pools. Uncertain decisions remain in the denominator. Controls are shown separately.</p>
      <p>All languages averages language rates equally. Automatic scores cover all five languages. C1 uses the languages with scored responses for each method. Use one language and assignment to check differences in sample composition or screening criteria. C1 pools may use different filters, budgets and seeds from the benchmark.</p>
      <p>To validate C1 against C2 and C3, open the C1 assignment’s annotation preview in Setup and choose the matching follow-up assignment.</p>
    </details>
  </section>`,'Back to Setup',()=>{});
  const root=$('sampling-eval'),modal=$('modal');
  const source=$('ev-source'),metric=$('ev-metric'),outcome=$('ev-outcome'),partial=$('ev-partial');
  let lang='macro',mode='auto',batches=[],busy=false,message='',summary,unavailable=false;
  const pct=x=>(100*x).toFixed(1)+'%';
  function format(x){
    switch(metrics[metric.value][1]){
      case 'percent':return pct(x);
      case 'rare':return (x*100).toFixed(3)+'%';
      case 'time':return (x/1000).toFixed(2)+' s';
      case 'number':return x.toFixed(2);
      default:return x.toFixed(3);
    }
  }
  const value=(l,m)=>auto.get(l+'/'+m)[metric.value];
  const human=(l,m)=>summary.get(l+'/'+m);
  const label=(l,m)=>human(l,m).rates[outcome.value];
  const scoped=()=>batches.filter(b=>(lang==='macro'||b.language===lang)&&(!source.value||b.copy===source.value));
  function updateSources(){
    const previous=source.value;
    const available=new Map(batches.filter(b=>lang==='macro'||b.language===lang).map(b=>[b.copy,b]));
    source.innerHTML='<option value="">All matching assignments</option>'+[...available.values()].map(b=>
      `<option value="${h(b.copy)}">${h(b.language.toUpperCase()+' · '+b.name+' · '+b.copy.slice(0,6))}</option>`).join('');
    if(available.has(previous))source.value=previous;
    source.disabled=!available.size;
  }
  function render(){
    const group=scoped(),n=new Set(group.map(b=>b.copy)).size;
    const total=key=>group.reduce((s,b)=>s+b[key],0);
    summary=dashboardSummary(batches.filter(b=>!source.value||b.copy===source.value),languages,partial.checked);
    for(const btn of root.querySelectorAll('[data-lang]'))btn.setAttribute('aria-pressed',btn.dataset.lang===lang);
    const macro=lang==='macro';
    $('ev-stats').innerHTML=[
      ['Benchmark draws',macro?'1,200':'240'],['Methods','8'],['C1 assignments',busy?'…':unavailable?'—':n],
      ['C1 judgments saved',busy?'…':unavailable?'—':total('saved').toLocaleString()+' / '+total('total').toLocaleString()]
    ].map(([title,num])=>`<div><small>${title}</small><strong>${num}</strong></div>`).join('');
    $('ev-status').textContent=busy?'Loading C1 responses…':[
      message,!n?(message?'':'No matched C1 pool here. Create a pool in Setup and collect or import responses.'):
      (partial.checked?'Provisional rates use saved responses.':'Rates use complete method lists only.')+
      (group.some(b=>!b.expanded)?' Includes material outside the expanded benchmark.':'')
    ].filter(Boolean).join(' ');
    const max=metrics[metric.value][1]==='percent'?1:Math.max(...methods.map(m=>value(lang,m)),1e-9);
    const bar=(x,size,txt,kind)=>`<div class="ev-series ${kind}"><span class="ev-track"><i style="width:${Math.min(100,100*x/size)}%"></i></span><strong>${txt}</strong></div>`;
    const row=m=>{
      const r=human(lang,m),rate=label(lang,m);
      const status=busy?'Loading…':unavailable?'Unavailable':!r.total?'—':rate===null?'Pending':pct(rate);
      return `<div class="ev-row"><strong>${dashboardMethods[m]||'Random controls'}</strong>
        ${m==='controls'?'<span class="hint">C1 only</span>':bar(value(lang,m),max,format(value(lang,m)),'ev-auto')}
        ${rate===null?`<span class="ev-empty">${status}</span>`:bar(rate,1,status,'ev-human')}
        <small>${r.total?r.saved+' / '+r.total:'—'}${r.n&&macro?' · '+r.languages+'/5 languages':''}</small></div>`;
    };
    $('ev-bars').innerHTML=`<div class="ev-row ev-heading"><span>Method</span><span class="ev-auto">${metrics[metric.value][0]}</span>
      <span class="ev-human">${dashboardOutcomes[outcome.value]}</span><span>C1 saved / assigned</span></div>`+
      methods.map(row).join('')+(human(lang,'controls').total?row('controls'):'');
    $('ev-note').textContent=metrics[metric.value][2]+' '+(max!==1?'Automatic bars scale to the highest displayed value. ':'')+
      'C1 bars use 0–100%. A dash means no matching data.'+(macro?' Language averages use available data.':'');
    renderAgreementPanel();
    renderMatrix();
  }
  const pool=$('ia-group'),subset=$('ia-method');
  let groups=[];
  function renderAgreementPanel(){
    const previous=groups[Number(pool.value)]?.[0];
    groups=screeningGroups(batches.filter(b=>lang==='macro'||b.language===lang))
      .filter(g=>!source.value||g.some(b=>b.copy===source.value));
    pool.innerHTML=groups.map(([b],i)=>`<option value="${i}">${h(b.title)} · ${b.pool.slice(0,6).replace(/[^a-z0-9-]/gi,'')} · ${i+1}</option>`).join('');
    const selected=groups.findIndex(g=>g[0].copy===previous?.copy&&g[0].pool===previous.pool);
    if(selected>=0)pool.value=String(selected);
    pool.disabled=subset.disabled=$('ia-export').disabled=!groups.length;
    renderScores();
  }
  function renderScores(){
    const group=groups[Number(pool.value)],previous=subset.value;
    $('ia-results').replaceChildren();
    $('ia-criteria').textContent=group?.[0].criteria||'';
    if(!group){
      subset.replaceChildren();
      $('ia-status').textContent=busy?'Loading…':unavailable?'C1 results unavailable.':'No matching C1 pools for this selection.';
      return;
    }
    const choices={all:'All items',...Object.fromEntries(methods.filter(m=>group[0].key.methods[m]).map(m=>[m,dashboardMethods[m]])),controls:'Random controls'};
    subset.innerHTML=options(choices);
    if(Object.hasOwn(choices,previous))subset.value=previous;
    const r=screeningAgreement(group,subset.value);
    $('ia-status').textContent=`${group.length} copies · ${r.raters} contributing reviewers · ${r.items} / ${r.total} shared items · ${r.pairs} rating pairs`+
      (r.conflicts?' · '+r.conflicts+' conflicting repeats excluded':'');
    if(!r.items){
      $('ia-results').textContent=new Set(group.map(b=>b.rater)).size<2?'Assign this pool to another annotator in Setup to measure agreement.':'Waiting for two reviewers to save answers on the same items.';
    }else{
      $('ia-results').innerHTML='<div class="ia-row"><strong>Question</strong><strong>Pairwise agreement</strong><strong>Nominal α</strong></div>'+
        r.scores.map(s=>`<div class="ia-row"><span>${agreementQuestions[s.field]}</span>
          <div class="ev-series ev-human"><span class="ev-track"><i style="width:${100*s.observed}%"></i></span><strong>${pct(s.observed)}</strong></div>
          <strong>${s.alpha===null?'Undefined':s.alpha.toFixed(3)}</strong></div>`).join('');
    }
    $('ia-export').onclick=()=>{
      const header=['language','pool','iteration','criteria','method','reviewers','shared_items','total_items','pairs','excluded_conflicts','question','pairwise_agreement','nominal_alpha'];
      const rows=Object.keys(choices).flatMap(m=>{
        const x=screeningAgreement(group,m),b=group[0];
        return x.scores.map(s=>[b.language,b.pool,b.iteration,b.criteria,m,x.raters,x.items,x.total,x.pairs,x.conflicts,s.field,s.observed,s.alpha]);
      });
      downloadFile(new Blob([encodeCsv(header,rows)],{type:'text/csv;charset=utf-8'}),'c1-agreement-'+group[0].language+'.csv');
    };
  }
  pool.onchange=subset.onchange=renderScores;
  function renderMatrix(){
    for(const btn of root.querySelectorAll('[data-mode]'))btn.setAttribute('aria-pressed',btn.dataset.mode===mode);
    const measure=(l,m)=>{
      const r=human(l,m);
      return mode==='auto'?value(l,m):mode==='c1'?label(l,m):r.total?r.saved/r.total:null;
    };
    const title=mode==='auto'?metrics[metric.value][0]:mode==='c1'?dashboardOutcomes[outcome.value]:'Saved / assigned';
    const max=mode==='auto'?Math.max(...methods.flatMap(m=>languages.map(l=>measure(l,m))),1e-9):1;
    const cell=(l,m)=>{
      const v=measure(l,m),r=human(l,m);
      const txt=v===null?'—':mode==='auto'?format(v):mode==='progress'?r.saved+'/'+r.total:pct(v);
      const detail=mode==='auto'?'30 seeds':r.total?r.saved+' of '+r.total+' saved · '+r.n+' scored':'No matching data';
      return `<td><button type="button" data-cell="${l}" title="${detail}" aria-label="${assignmentLanguages[l]}, ${dashboardMethods[m]}, ${txt}, ${detail}"
        style="--fill:${v===null?0:Math.round(6+38*v/max)}%">${txt}</button></td>`;
    };
    $('ev-matrix').innerHTML=`<p class="hint">${title} · Deeper color means a higher value. Select a cell to view that language above.</p>
      <div class="ev-scroll"><table class="${mode==='auto'?'ev-auto':'ev-human'}"><thead><tr><th>Method</th>${languages.map(l=>`<th scope="col">${assignmentLanguages[l]}</th>`).join('')}</tr></thead>
      <tbody>${methods.map(m=>`<tr><th scope="row">${dashboardMethods[m]}</th>${languages.map(l=>cell(l,m)).join('')}</tr>`).join('')}</tbody></table></div>`;
  }
  function choose(l){
    lang=l;source.value='';updateSources();render();
  }
  $('ev-languages').onclick=e=>{if(e.target.dataset.lang)choose(e.target.dataset.lang);};
  $('ev-mode').onclick=e=>{if(e.target.dataset.mode){mode=e.target.dataset.mode;renderMatrix();}};
  $('ev-matrix').onclick=e=>{
    if(!e.target.dataset.cell)return;
    lang=e.target.dataset.cell;updateSources();render();modal.scrollTop=0;
  };
  source.onchange=()=>{
    if(source.value)lang=batches.find(b=>b.copy===source.value).language;
    render();
  };
  metric.onchange=outcome.onchange=partial.onchange=render;
  $('ev-export').onclick=()=>{
    const rows=[];
    for(const l of lang==='macro'?languages:[lang])for(const m of [...methods,'controls']){
      const r=human(l,m);
      if(m==='controls'&&!r.total)continue;
      rows.push([l,m,...Object.keys(metrics).map(k=>auto.get(l+'/'+m)?.[k]),r.saved,r.total,r.n,
        ...Object.keys(dashboardOutcomes).map(k=>r.rates[k]),partial.checked?'include partial':'complete lists',source.value||'all']);
    }
    const headers=['language','method',...Object.keys(metrics),'saved','assigned','scored',...Object.keys(dashboardOutcomes),'C1 scope','assignment'];
    downloadFile(new Blob([encodeCsv(headers,rows)],{type:'text/csv;charset=utf-8'}),'sampling-evaluation-'+lang+'.csv');
  };
  async function refresh(){
    if(busy)return;
    busy=true;batches=[];message='';unavailable=false;
    $('ev-reload').disabled=$('ev-export').disabled=true;
    render();
    const sources=new Map(state.passages.filter(p=>p.samplingAudit?.screening).map(p=>[p.id,p]));
    const fresh=[];
    let failures=0,skipped=0;
    try{
      const response=hosted?await hostedRequest('/api/assignments',{signal:AbortSignal.timeout(15000)}):null;
      if(hosted&&!response.ok)throw Error('Could not load assignments');
      const links=hosted?await response.json():state.offlineAssignments||[];
      const queue=[...new Set(links.filter(a=>a.workflowDirection==='screening'&&(hosted||a.received)).map(a=>a.id))];
      const worker=async()=>{
        while(queue.length&&root.isConnected&&modal.open){
          const id=queue.shift();
          try{
            const data=await readAdminResponses(id);
            if(data.copyId!==id)throw Error('Mismatched assignment');
            const result=dashboardScores(data,sources);
            fresh.push(...result.batches);skipped+=result.skipped;
          }catch{failures++;}
        }
      };
      await Promise.all(Array.from({length:Math.min(queue.length,3)},worker));
      batches=fresh.sort((a,b)=>a.copy.localeCompare(b.copy));
      message=[failures?failures+' assignments failed to load. Retry Refresh C1.':'',skipped?skipped+' passages excluded without a matching pool audit.':''].filter(Boolean).join(' ');
    }catch{message='Unable to load the assignment list. Retry Refresh C1.';}
    finally{
      busy=false;
      unavailable=!!message&&!batches.length;
      if(root.isConnected&&modal.open){
        $('ev-reload').disabled=$('ev-export').disabled=false;
        updateSources();render();
      }
    }
  }
  $('ev-reload').onclick=refresh;
  void refresh();
}
