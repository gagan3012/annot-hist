const assignmentLanguages = Object.freeze({de: 'German', en: 'English', it: 'Italian', pl: 'Polish', tr: 'Turkish'});
function assignmentTitle(name, language) {
  return Object.hasOwn(assignmentLanguages, language) ? name + ' · ' + language.toUpperCase() : name;
}

const workflowLevels = ['Sentence', 'Span'];
const workflowOrders = {
  screening: ['C1'],
  passes: ['C2', 'C3'],
  flexible: workflowLevels,
  'sentence-first': workflowLevels,
  'span-first': ['Span', 'Sentence'],
  cycles: ['C1', 'C2', 'C3'],
};
const normalizeWorkflowDirection = (direction) => direction === 'paragraph-first' ? 'sentence-first' : direction;

function validCyclePlan(plan, sections) {
  return Number.isSafeInteger(plan?.iteration) && plan.iteration > 0 &&
    (plan.showC2Context === undefined || typeof plan.showC2Context === 'boolean') &&
    (plan.criteria === undefined || (typeof plan.criteria === 'string' && plan.criteria.length <= 1500)) &&
    typeof plan.changes === 'string' && plan.changes.length <= 1500 &&
    (plan.iteration === 1 || plan.changes.trim().length > 0) &&
    sections.every(id => ['C2', 'C3'].includes(plan.mapping?.[id])) &&
    ['C2', 'C3'].every(cycle => sections.some(id => plan.mapping[id] === cycle));
}

function progressForSample(draft, index, paragraph, direction) {
  const saved = draft?.sampleWorkflow?.[index];
  if (saved && Array.isArray(saved.completed)) return saved;

  const previous = draft?.workflow?.[paragraph];
  if (!previous) return {completed: []};
  const oldOrder = direction === 'paragraph-first' ? ['Paragraph', ...workflowLevels] : direction === 'span-first' ? [...workflowOrders['span-first'], 'Paragraph'] : [];
  const finished = Array.isArray(previous.completed) ? previous.completed : oldOrder.slice(0, Number.isInteger(previous.step) ? Math.max(0, previous.step) : 0);
  const completed = workflowLevels.filter((level) => finished.includes(level) || previous.reviewed?.[level]?.[index] === true);
  const activeLevel = workflowLevels.includes(previous.activeLevel) && !completed.includes(previous.activeLevel) ? previous.activeLevel : undefined;
  return {completed, activeLevel};
}

function sampleFinished(draft, index, paragraph, direction) {
  if (direction === 'cycles' || direction === 'passes' || direction === 'screening') {
    const cycles = draft?.sampleWorkflow?.[index]?.cycles;
    return workflowOrders[direction].every(id => cycles?.[id]?.saved === true);
  }
  return completedSampleProgress(progressForSample(draft, index, paragraph, direction));
}

function completedSampleProgress({saved, completed}) {
  return typeof saved === 'boolean' ? saved : workflowLevels.every((level) => completed.includes(level));
}

function assignmentProgress(passages, draftFor, direction) {
  let total = 0;
  let finished = 0;
  let started = false;
  for (const passage of passages) {
    const draft = draftFor(passage.id);
    const units = passage.sampleUnits || passage.units || [];
    total += units.length;
    units.forEach(({paragraph}, index) => {
      if (sampleFinished(draft, index, paragraph, direction)) finished += 1;
    });
    started ||= [draft?.sampleWorkflow, draft?.workflow, draft?.sentences, draft?.units, draft?.paragraphs].some((entries) => entries && Object.keys(entries).length > 0);
  }
  const status = total > 0 && finished === total ? 'finished' : started ? 'in-progress' : 'not-started';
  return {status, finished, total};
}

const screeningFields={
  bias:['Bias in the statement',['Explicit','Implicit','Both','Absent','Uncertain']],
  insinuation:['Insinuation',['Present','Absent','Uncertain']],
  group:['Group reference',['Explicit','Implicit','Underspecified','Absent','Uncertain']],
  context:['Enough context to judge?',['Yes','No','Uncertain']]
};
function screeningComplete(entry){
  return ['relevant','irrelevant','uncertain'].includes(entry?.kind)&&
    Object.entries(screeningFields).every(([key,[,values]])=>values.includes(entry.screening?.[key]));
}
// Only the organizer retains membership. Shuffle IDs independently of method rank.
function screeningPool(draws,seed){
  const records=new Map(),methods={};
  let controls;
  for(const [name,draw] of Object.entries(draws)){
    const fixed=draw.rows.filter(r=>r.group==='control').map(r=>r.id);
    controls??=fixed;
    if(JSON.stringify(controls)!==JSON.stringify(fixed))throw Error('The methods must share controls.');
    methods[name]=[];
    for(const row of draw.rows){
      if(row.group!=='control')methods[name].push(row.id);
      records.set(row.id,row);
    }
  }
  const ids=[...records.keys()].sort();
  let n=seed>>>0;
  for(let i=ids.length-1;i>0;i--){
    n=(Math.imul(n,1664525)+1013904223)>>>0;
    const j=Math.floor(n/4294967296*(i+1));
    [ids[i],ids[j]]=[ids[j],ids[i]];
  }
  return {rows:ids.map(id=>records.get(id)),key:{seed,ids,methods,controls}};
}
function screeningScores(key,entries){
  const judged=new Map();
  for(const e of entries)if(e.cycle==='C1'&&e.saved&&screeningComplete({...e,kind:e.decision}))
    judged.set(key.ids[e.index],e);
  return Object.entries({...key.methods,controls:key.controls}).map(([method,ids])=>{
    const saved=ids.map(id=>judged.get(id)).filter(Boolean);
    const count=f=>saved.filter(f).length;
    const relevant=count(e=>e.decision==='relevant');
    return {method,total:ids.length,saved:saved.length,relevant,uncertain:count(e=>e.decision==='uncertain'),
      implicit:count(e=>['Implicit','Both'].includes(e.screening.bias)),
      insinuation:count(e=>e.screening.insinuation==='Present'),
      implicitGroup:count(e=>e.screening.group==='Implicit'),contextMissing:count(e=>e.screening.context==='No'),
      yield:ids.length&&saved.length===ids.length?relevant/ids.length:null};
  });
}
// Pair only completed judgments. Never infer bias from the existence of a label.
function compareScreening(source,first,followup){
  const key=source.samplingAudit.screening;
  const linked=data=>{
    const passage=data.passages.find(p=>p.id===source.id);
    if(!passage||passage.text!==source.text||data.language!==key.language||
       passage.units.length!==key.ids.length||passage.units.some((u,i)=>u.metadata?.candidate_id!==key.ids[i]||
         u.start!==source.sampleUnits[i].start||u.end!==source.sampleUnits[i].end))
      throw Error('Choose two assignments from this exact C1 pool and language.');
    return passage.annotations.A||{};
  };
  if(first.workflowDirection!=='screening'||followup.workflowDirection!=='passes')
    throw Error('Choose a C1 screening and a C2/C3 assignment.');
  const a=linked(first),b=linked(followup);
  const saved=(draft,cycle)=>new Map((draft.sentences||[]).filter(e=>e.saved&&e.cycle===cycle).map(e=>[e.index,e]));
  const c1=saved(a,'C1'),c2=saved(b,'C2'),c3=saved(b,'C3');
  const paragraph=new Map((b.paragraphs||[]).map(e=>[e.index,e]));
  const codes=e=>(e?.objects||[]).flatMap(o=>o.codes).filter(l=>l.decision==='label'&&!l.code.startsWith('none:')).map(l=>l.code);
  const pairs=new Map();
  key.ids.forEach((id,i)=>{
    const entry=c1.get(i);
    if(!entry||!screeningComplete({...entry,kind:entry.decision})||!c2.has(i)||!c3.has(i))return;
    const groups=codes(c2.get(i)),acts=[...codes(c3.get(i)),...codes(paragraph.get(source.sampleUnits[i].paragraph))];
    const span=Boolean(c2.get(i).groupSpans?.length);
    const group=span||groups.some(code=>code!=='wp3.reference.absent');
    const speech=acts.some(code=>!/^wp3\.(context|confidence|reference)\./.test(code)&&
      !['wp3.expression.absent','wp3.expression.uncertain'].includes(code));
    const all=[...groups,...acts];
    pairs.set(id,{group,span,speech,decision:entry.decision,
      implicit:all.includes('wp3.reference.implicit'),insinuation:all.includes('wp3.inference.insinuation'),
      othering:all.some(code=>/^biasOth(?: |$)/.test(code))});
  });
  const configured=new Set((followup.schema?.categories||[]).filter(c=>followup.categories.includes(c.id)).flatMap(c=>c.labels.map(l=>l.code)));
  return Object.entries({...key.methods,controls:key.controls}).map(([method,ids])=>{
    const rows=ids.map(id=>pairs.get(id)).filter(Boolean);
    const count=f=>rows.filter(f).length;
    const relevant=count(r=>r.decision==='relevant');
    const groupHits=count(r=>r.decision==='relevant'&&r.group);
    return {method,total:ids.length,paired:rows.length,relevant,groupHits,
      c2Groups:count(r=>r.group),c2Spans:count(r=>r.span),c3Labels:count(r=>r.speech),
      missedGroups:count(r=>r.decision==='irrelevant'&&r.group),
      uncertainGroups:count(r=>r.decision==='uncertain'&&r.group),
      othering:[...configured].some(code=>/^biasOth(?: |$)/.test(code))?count(r=>r.othering):null,
      implicitGroup:configured.has('wp3.reference.implicit')?count(r=>r.implicit):null,
      insinuation:configured.has('wp3.inference.insinuation')?count(r=>r.insinuation):null,
      groupYield:rows.length&&rows.length===ids.length?count(r=>r.group)/rows.length:null};
  });
}
if (typeof module !== 'undefined') module.exports = {assignmentLanguages, assignmentTitle, validCyclePlan, workflowOrders, normalizeWorkflowDirection, assignmentProgress,screeningPool,screeningScores,screeningComplete,compareScreening};
