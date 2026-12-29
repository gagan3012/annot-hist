const $ = (id) => document.getElementById(id);
const h = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[char]));
const assignment = JSON.parse($('assignment-payload').textContent);
const hosted = JSON.parse($('hosted-payload').textContent);
const cloud = window.histoCloud;
const hostedRequest = cloud?.request || window.fetch.bind(window);
const offlineTemplate = assignment || hosted ? null : `<!doctype html>\n${document.documentElement.outerHTML.replace(/<script type="application\/json" id="pilot-(?:pool|review|en|it|pl|tr|index|large-[a-z]{2})">[^<]*<\/script>/g,'')}`;
const key = assignment ? `histobias-assignment-${assignment.id}` : 'histobias-pilot-v1';
const tutorialKey = `${key}-tutorial-seen`;
let state = { passages: assignment?.passages || [...examples], readings: {} };
if (hosted) {
  if (hosted.state) state = assignment ? {...hosted.state, passages: assignment.passages} : hosted.state;
}
else {
  try { state = JSON.parse(localStorage.getItem(key)) || state; } catch { /* Start with sample data if storage is unavailable. */ }
}
const ppcSampleId = 'ppc-de-bundestag-pilot';
if (!assignment && !state.passages.some(({id}) => id === ppcSampleId)) {
  state.passages = [...state.passages, {
    id: ppcSampleId,
    title: 'PPC German · Bundestag pilot',
    source: 'Hugging Face · gagan3012/ppc · de/train · bundestag_official',
    ...csvSamples(parseCsv(ppcSampleCsv), 0),
  }];
}
// Restore newly supported source details only for unchanged built-in samples.
if (!assignment) {
  const pilot = state.passages.find(item => item.id === ppcSampleId);
  if (pilot?.sampleUnits?.some(unit => !unit.metadata)) {
    const source = csvSamples(parseCsv(ppcSampleCsv), 0);
    if (pilot.text === source.text) pilot.sampleUnits.forEach((unit, index) => {
      const match = source.sampleUnits[index];
      if (match?.start === unit.start && match.end === unit.end) unit.metadata ??= match.metadata;
    });
  }
}
const defaultSchemaModel = buildSchemaModel(defaultSchema);
let schemaDefinition = sentenceSpanSchema(parseSchema(assignment ? assignment.schema : state.schemaDefinition) || defaultSchema);
let schemaModel = buildSchemaModel(schemaDefinition);
let {schema, codes, order} = schemaModel;
let schemaEdit = null;
let schemaCategoryIndex = 0;
let importedSchemaVersion = null;
const yamlSizeLimit = 512 * 1024;
let passageId = state.passages.some(({id}) => id === state.session?.passageId) ? state.session.passageId : state.passages[0].id;
const reader = assignment?.reader || 'A';
let unitIndex = state.session?.unitIndex ?? 0;
let objectIndex = 0;
let selectedText = null;
let labelQuery = '';
let availableSections = new Set(assignment?.sections || schema.map(([section]) => section));
const scoped = Boolean(assignment?.sections && availableSections.size < schema.length);
let activeSection = availableSections.size === 1 ? [...availableSections][0] : null;
let page = assignment ? 'edit' : 'setup';
let annotationToolsOpen = false;
let savedRevision = hosted?.revision || 0;
let hostedDirty = false;
let hostedWriteInFlight = false;
let hostedConflict = false;
let refreshingAssignments = false;
let lastProgressCheck = new Date();
let saveTimer;
let offlineProgressMigrated = false;
let practice = null;

const familyColors = {
  anchor: ['#d8eaff', '#376ca6'],
  '1.1': ['#fbe2ec', '#a04d74'], '1.2': ['#d9eee8', '#27756a'],
  '1.3': ['#eadffa', '#7852a5'], '1.4': ['#fff0c8', '#896013'],
  '2.1': ['#ffdfd3', '#ae523e'], '2.2': ['#ddebff', '#3b68a0'],
  '2.3': ['#e5edcf', '#5a742c'], '2.4': ['#f9e3f7', '#934e92'],
  '3.1': ['#e3e7f6', '#565e91'], '3.2': ['#f2e7d8', '#845f36'],
};
const palette = Object.values(familyColors);
const colorPair = (family) => Object.hasOwn(familyColors, family) ? familyColors[family] : palette[(family?.split('').reduce((sum, char) => sum + char.charCodeAt(0), 0) || 0) % palette.length];
const colorStyle = (family) => {const [background, line] = colorPair(family); return `--tag-bg:${background};--tag-line:${line}`;};

const editorState = () => practice?.state || cyclePreview?.state || state;
const passage = () => editorState().passages.find(({id}) => id === passageId);
const unitName = (item = passage()) => item.segmentation === 'paragraph' ? 'paragraph' : item.segmentation === 'line' ? 'line' : 'sentence';
const emptyObject = (kind = 'whole') => ({kind, name: '', codes: [], anchor: null});
const emptyUnit = () => ({kind: '', objects: [emptyObject()], issues: [], notes: ''});
function reading(who = reader) {
  return editorState().readings[passageId]?.[who] || {committed: false, units: {}};
}
function saveableReading() {
  const pair = editorState().readings[passageId] ??= {};
  return pair[reader] ??= {committed: false, units: {}};
}
function unit(create = false) {
  if (cycleId()) {
    if (!create) return reading().units[unitIndex]?.[cycleId()] || emptyUnit();
    const records = saveableReading().units[unitIndex] ??= {};
    return records[cycleId()] ??= emptyUnit();
  }
  return create ? (saveableReading().units[unitIndex] ??= emptyUnit()) : reading().units[unitIndex] || emptyUnit();
}
function save() {
  if (cyclePreview) return;
  if (practice) {
    if (practice.savedSample && practice.savedSample !== JSON.stringify(unit())) {
      practice.savedSample = null;
      renderPracticeGuide();
    }
    return;
  }
  if (page === 'edit') state.session = {passageId, reader, unitIndex, ...(isPassWorkflow() ? {pass: cycleId()} : {})};
  if (hosted) {
    hostedDirty = true;
    if (hostedConflict) return;
    $('saved').textContent = 'Saving…';
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flushHostedSave, 250);
    return;
  }
  try { localStorage.setItem(key, JSON.stringify(state)); $('saved').textContent = '● Saved locally'; }
  catch { $('saved').textContent = 'Local storage unavailable · export to keep your work'; }
}

async function flushHostedSave() {
  if (!hosted || !hostedDirty || hostedWriteInFlight || hostedConflict) return;
  hostedWriteInFlight = true;
  hostedDirty = false;
  let saved = false;
  $('retry-save').hidden = true;
  try {
    const draft = assignment ? {readings: state.readings, session: state.session, profile: state.profile} : state;
    const response = await hostedRequest(hosted.statePath, {
      method: 'PUT', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({revision: savedRevision, state: draft}), signal: AbortSignal.timeout(10000),
    });
    if (response.status === 409) {
      hostedConflict = true;
      $('saved').textContent = 'A newer draft was saved in another tab. Download your current work before reloading.';
      return;
    }
    if (!response.ok) throw new Error('Save failed');
    savedRevision = (await response.json()).revision;
    saved = true;
    $('saved').textContent = '● Saved to your account';
  } catch {
    $('saved').textContent = 'Save failed. You can still download your work.';
    $('retry-save').hidden = false;
  } finally {
    hostedWriteInFlight = false;
    hostedDirty ||= !saved;
    if (saved && hostedDirty) void flushHostedSave();
  }
}
const unitCache = new WeakMap();
const contextSentenceCache = new WeakMap();
function unitsFor(item) {
  if (item.sampleUnits) return item.sampleUnits;
  if (unitCache.has(item)) return unitCache.get(item);
  const {text, segmentation} = item;
  let offset = 0;
  let paragraph = 0;
  const units = [];
  for (const part of text.split(/(\r?\n[^\S\r\n]*\r?\n(?:[^\S\r\n]*\r?\n)*)/)) {
    const body = part.trim();
    if (body) {
      const paragraphStart = offset + part.length - part.trimStart().length;
      const paragraphEnd = paragraphStart + body.length;
      const samples = segmentation === 'line' ? Array.from(body.matchAll(/[^\r\n]+/g), (match) => ({
        start: paragraphStart + match.index + match[0].length - match[0].trimStart().length,
        end: paragraphStart + match.index + match[0].trimEnd().length,
      })) : sentenceRanges(body, paragraphStart);
      for (const range of samples) units.push({...range, paragraph, paragraphStart, paragraphEnd});
      paragraph += 1;
    }
    offset += part.length;
  }
  unitCache.set(item, units);
  return units;
}

function contextForSample(item, index) {
  const unit = unitsFor(item)[index];
  if (unit.context) return unit.context;
  if (unit.contextWindow) {
    const before = sentenceRanges(item.text.slice(unit.paragraphStart, unit.start), unit.paragraphStart).slice(-contextRadius);
    const after = sentenceRanges(item.text.slice(unit.end, unit.paragraphEnd), unit.end).slice(0, contextRadius);
    return {start: before[0]?.start ?? unit.start, end: after.at(-1)?.end ?? unit.end, before: before.length, after: after.length};
  }
  if (!contextSentenceCache.has(item)) {
    const units = unitsFor(item);
    const sentences = [];
    const byLine = unitName(item) !== 'sentence';
    const ranges = units.map((unit) => {
      const first = sentences.length;
      const parts = byLine ? sentenceRanges(item.text.slice(unit.start, unit.end), unit.start) : [unit];
      sentences.push(...(parts.length ? parts : [unit]));
      return {first, last: sentences.length - 1};
    });
    contextSentenceCache.set(item, {sentences, ranges});
  }
  const {sentences, ranges} = contextSentenceCache.get(item);
  const {first, last} = ranges[index];
  const before = Math.min(contextRadius, first);
  const after = Math.min(contextRadius, sentences.length - 1 - last);
  return {start: sentences[first - before].start, end: sentences[last + after].end, before, after};
}

function workflowOrderLabel(direction) {
  if (direction === 'screening') return 'C1 · Sampling evaluation only';
  if (direction === 'passes') return 'C2 then C3 · All groups and spans first, then all speech acts';
  if (direction === 'cycles') return 'Three cycles · Relevance → Groups → Speech acts';
  if (direction === 'flexible') return 'Annotator chooses';
  const first = workflowOrders[normalizeWorkflowDirection(direction)]?.[0];
  return first ? `Start with ${first}` : '';
}
function savedWorkflowDirection() {
  if (practice) return 'sentence-first';
  if (cyclePreview) return screeningOnly()?'screening':'passes';
  if (Object.hasOwn(workflowOrders, normalizeWorkflowDirection(assignment?.workflowDirection))) return assignment.workflowDirection;
  if (Object.hasOwn(workflowOrders, normalizeWorkflowDirection(state.workflowDirection))) return state.workflowDirection;
  return assignment ? 'paragraph-first' : 'flexible';
}
const workflowDirection = () => normalizeWorkflowDirection(savedWorkflowDirection());
const flowOrder = () => cycleId() ? workflowLevels : workflowOrders[workflowDirection()];
const flexibleWorkflow = () => workflowDirection() === 'flexible';
const sampleProgress = () => cycleId() ? cycleProgress() : progressForSample(reading(), unitIndex, unitsFor(passage())[unitIndex].paragraph, savedWorkflowDirection());
function currentLevel() {
  const progress = sampleProgress();
  if (workflowLevels.includes(progress.activeLevel)) return progress.activeLevel;
  if (flexibleWorkflow() || completedSampleProgress(progress)) return undefined;
  return flowOrder().find((level) => supportsMode(level) && !progress.completed.includes(level)) || flowOrder().find(supportsMode);
}
function saveableProgress() {
  if (cycleId()) return cycleProgress(true);
  const workflow = saveableReading().sampleWorkflow ??= {};
  return workflow[unitIndex] ??= sampleProgress();
}
const codeValue = ({code, parameter}) => parameter ? code.replace(/\[.*\]/, () => `[${parameter}]`) : code;
const codeInfo = (code) => schemaModel.info(code) || state.retiredLabels?.find((label) => label.code === code) || defaultSchemaModel.info(code) || {code, name: code, description: 'Label from an earlier schema.', family: 'Earlier schema', section: 'anchor', level: 'Sentence'};
function labelName({code, parameter}) {
  const {name, family, isNone} = codeInfo(code);
  return isNone ? `${family}: None` : parameter ? `${name} (${parameter})` : name;
}
const ordered = (items, model = schemaModel) => [...items].sort((a, b) => (model.order.get(a.code) ?? Infinity) - (model.order.get(b.code) ?? Infinity));
const hasTargetContent = (target, index) => index > 0 || target.codes.length || target.anchor || target.name.trim();
const labeledTargets = (entry) => entry.objects.filter((item, index) => item.kind !== 'paragraph' && hasTargetContent(item, index));
const canSkipSample = (entry) => !['null', 'none', 'skipped'].includes(entry.kind) && !labeledTargets(entry).length;
const hasAnnotations = (entry) => Boolean(entry.kind || entry.screening || entry.notes?.trim() || Object.values(entry.inference || {}).some(Boolean) || entry.issues.length || labeledTargets(entry).length);
function complete(entry) {
  if (entry?.kind === 'null' || entry?.kind === 'none') return true;
  if (entry?.kind !== 'coded') return false;
  const targets = labeledTargets(entry);
  return targets.length > 0 && targets.every((target) => target.codes.length && (['whole', 'span-review'].includes(target.kind) || targets.length === 1 || target.name.trim() || target.anchor));
}
const anchoredKinds = new Set(['region', 'sentence', 'paragraph']);
const targetScope = (target, index) => anchoredKinds.has(target.kind) || target.kind === 'span-review' ? target.kind : index === 0 && !target.anchor && !target.name.trim() ? 'whole-sample' : 'speech-object';
const labelMode = (target) => ['region', 'span-review'].includes(target?.kind) ? 'Span' : target?.kind === 'paragraph' ? 'Paragraph' : 'Sentence';
function allowsLevel(level, mode) {
  return mode === 'Span' ? hasSpanLevel(level) : level.startsWith(mode);
}
const hasSpanLevel = (level) => level === 'Span' || level.endsWith(' + span');
function enabledSections(mode) {
  const sections = cycleSections();
  return new Set(schema.filter(([section, , level]) => sections.has(section) && allowsLevel(level, mode)).map(([section]) => section));
}
const supportsMode = (mode) => enabledSections(mode).size > 0;
function targetName(target, index) {
  if (target.kind === 'span-review') return `Span review for this ${unitName()}`;
  if (target.name.trim()) return target.name.trim();
  if (target.anchor) return passage().text.slice(target.anchor.start, target.anchor.end);
  return targetScope(target, index) === 'whole-sample' ? `Whole ${unitName()}` : `Speech object ${index + 1}`;
}

function selectionTarget() {
  if (!selectedText || reading().committed || !canAttach(selectedText, 'Sentence + span')) return null;
  const item = passage();
  const bounds = unitsFor(item)[unitIndex];
  const sentences = unitName(item) !== 'sentence' ? sentenceRanges(item.text.slice(bounds.start, bounds.end), bounds.start) : [bounds];
  const sentence = sentences.find(({start, end}) => selectedText.start === start && selectedText.end <= end &&
    (selectedText.end === end || /^[.!?…"'»”’)\]]+$/u.test(item.text.slice(selectedText.end, end))));
  return sentence ? {kind: 'sentence', anchor: {start: sentence.start, end: sentence.end}} : {kind: 'region', anchor: selectedText};
}

function targetIndex(entry, {kind, anchor}) {
  if (kind === 'span-review') return entry.objects.findIndex((item) => item.kind === kind);
  const existing = entry.objects.findIndex((item) => item.kind === kind && item.anchor?.start === anchor.start && item.anchor.end === anchor.end);
  if (existing >= 0) return existing;
  const {start, end} = unitsFor(passage())[unitIndex];
  const whole = kind === 'sentence' && anchor.start === start && anchor.end === end && targetScope(entry.objects[0], 0) === 'whole-sample';
  return whole ? 0 : -1;
}

function labelTarget(current = unit()) {
  const level = currentLevel();
  const highlighted = selectionTarget();
  const spanReview = level === 'Span' && objectIndex === 0;
  const selection = highlighted && labelMode(highlighted) === level ? highlighted : spanReview ? {kind: 'span-review', anchor: null} : null;
  const index = selection ? targetIndex(current, selection) : objectIndex;
  const item = index < 0 ? {...emptyObject(selection.kind), anchor: selection.anchor} : current.objects[index] || current.objects[0];
  return {selection, item, index};
}
const readyIn = (item) => unitsFor(item).filter(({paragraph}, index) => sampleFinished(editorState().readings[item.id]?.[reader], index, paragraph, savedWorkflowDirection())).length;
const totalReady = () => editorState().passages.reduce((total, item) => total + readyIn(item), 0);
const totalUnits = () => editorState().passages.reduce((total, item) => total + unitsFor(item).length, 0);
unitIndex = Math.max(0, Math.min(unitIndex, unitsFor(passage()).length - 1));

function renderWorkflow() {
  const stages = flowOrder();
  const progress = sampleProgress();
  const level = currentLevel();
  const finished = completedSampleProgress(progress);
  const controls = stages.map((stage) => {
    const done = progress.completed.includes(stage);
    const available = supportsMode(stage);
    const description = !available ? 'No categories assigned' : stage === 'Span' ? 'Highlight the exact words' : unitName() !== 'sentence' ? 'Label the whole ' + unitName() + ' or one sentence' : 'Label the whole sentence';
    const reviewed = done ? '<span aria-hidden="true">✓</span><span class="sr-only">Reviewed</span>' : '';
    return `<button type="button" data-workflow-level="${stage}" aria-pressed="${stage === level}" ${!available || reading().committed ? 'disabled' : ''}><strong>${stage} ${reviewed}</strong><span class="mode-description">${description}</span></button>`;
  }).join('');
  return `<section class="workflow" aria-labelledby="labeling-mode-title"><h3 id="labeling-mode-title">What do you want to label?</h3><div class="workflow-modes">${controls}</div>${finished && !cycleId() ? '<p>This sample is complete.</p>' : ''}</section>`;
}

function render() {
  document.body.dataset.page = page;
  const headings = {
    setup: ['Annotation setup', 'Prepare source material, review the codebook and assign passages to annotators.'],
    edit: practice ? ['Practice example', 'Try the example from Quick Start. Your practice stays separate from your assignment.'] : [assignment ? assignmentTitle(assignment.name, assignment.language) : 'Annotation preview', 'Read the sample, then label the whole sentence or highlight specific words.'],
    guide: ['Codebook', `Browse the categories and labels in ${schemaDefinition.name}.`],
    schema: ['Edit annotation schema', 'The saved schema will be used for new assignments.'],
  };
  [$('page-title').textContent, $('page-description').textContent] = headings[page];
  for (const [tab, panel] of [['setup', 'setup'], ['edit', 'editor'], ['guide', 'codebook']]) {
    $(`${tab}-tab`).toggleAttribute('aria-current', tab === page);
    if (tab === page) $(`${tab}-tab`).setAttribute('aria-current', 'page');
    $(panel).hidden = page !== tab;
  }
  $('setup-tab').hidden = Boolean(assignment);
  $('quick-start').hidden = page !== 'edit' || Boolean(practice || cyclePreview);
  $('preview-actions').hidden = !cyclePreview;
  $('saved').hidden = Boolean(cyclePreview);
  if (cyclePreview) {
    $('preview-actions').querySelector('.hint').textContent=screeningOnly()
      ? 'Answer all five C1 questions for each sample. Leaving this preview discards your answers.'
      : 'Complete C2 across all samples before starting C3. Leaving this preview discards your answers.';
    $('page-title').textContent = page === 'guide' ? 'Codebook · Cycle preview' : 'Cycle preview';
    $('leave-preview').textContent = cyclePreview.form ? 'Back to assignment' : 'Back to Setup';
  }
  $('practice-guide').hidden = !practice;
  $('export').hidden = Boolean(practice || cyclePreview) || page === 'setup' || page === 'schema';
  $('evaluate').hidden = !assignment?.schema?.evaluation || $('export').hidden;
  $('evaluate').textContent = state.profile?.evaluation ? 'Evaluation ✓' : 'Evaluate';
  $('schema-editor').hidden = page !== 'schema';
  $('schema-badge').textContent = schemaDefinition.name;
  if (page === 'setup') renderSetup();
  if (page === 'schema') renderSchemaEditor();
  if (page === 'edit') renderEditor();
  if (page === 'guide') renderCodebook();
}

function renderSetup() {
  const rows = state.passages.map((item) => `<li><div><strong>${h(item.title)}</strong><small>${h(item.source)}</small></div><span class="sample-count">${unitsFor(item).length} samples</span><div class="source-previews"><button class="outline small" data-preview-passage="${h(item.id)}">Preview</button><button class="outline small" data-preview-cycles="${h(item.id)}">${item.samplingAudit?.screening?'Preview C1':'Preview cycles'}</button>${item.samplingAudit?`<button type="button" class="outline small" data-audit="${h(item.id)}" title="Download sampling audit (JSON)" aria-label="Download audit for ${h(item.title)}">Audit</button>`:''}</div></li>`).join('');
  const links = hosted ? hosted.assignments || [] : state.offlineAssignments || [];
  $('setup').innerHTML = `<section class="panel"><div class="panel-head"><h2>Source data <span class="badge">${state.passages.length} ${state.passages.length === 1 ? 'passage' : 'passages'}</span></h2><div class="object-tabs"><button class="outline" id="sampling">Selection and sampling</button><button class="primary" id="add-passage">+ Add data</button></div></div>
    <ul class="setup-list sources">${rows}</ul></section>
    <section class="panel"><div class="panel-head"><h2>Assignments</h2>${hosted ? `<div class="object-tabs"><small class="hint" id="progress-checked">Last checked ${lastProgressCheck.toLocaleTimeString()}</small><button class="outline small" id="refresh-assignments" ${refreshingAssignments ? 'disabled' : ''}>Refresh progress</button></div>` : ''}</div><div class="setup-actions"><p>${hosted ? 'Create a private link for each annotator. Select Refresh progress to see the latest saved responses. Preview or download the latest work at any stage.' : 'Send an individual HTML copy to each annotator. Import their returned JSON to see progress and download responses.'}</p><div class="object-tabs"><button class="primary" id="share-copy">${hosted ? 'Create assignment link' : 'Create annotator copy'}</button><button class="outline" id="edit-schema">Edit schema</button>${hosted ? '' : '<button class="outline" id="import-offline-responses">Import returned JSON</button><input type="file" id="offline-responses-file" accept=".json,application/json" hidden>'}</div><p class="hint" id="assignment-status" role="status" hidden></p>
    <div id="assignment-list">${assignmentRows(links)}</div></div></section><section id="agreement" class="panel"></section>`;
  const pooled=state.passages.filter(p=>p.samplingAudit?.screening).reverse();
  const sources=[...pooled,...state.passages.filter(p=>!p.samplingAudit?.screening)];
  $('setup').insertAdjacentHTML('afterbegin',`<section class="panel c1-setup" aria-labelledby="c1-title">
    <div><h2 id="c1-title">C1 · Sampling evaluation</h2>
      <p class="hint">Screen sentences for relevance, bias, insinuation, group reference and context. Create a blinded pool to compare sampling methods.</p></div>
    <div class="object-tabs"><button class="outline" type="button" id="c1-pool">Create C1 pool</button>
      <button class="primary" type="button" id="sampling-dashboard">Evaluation dashboard</button></div>
    <label class="field">Screening material<select id="c1-source">${sources.map((item,i)=>`<option value="${h(item.id)}"${item.id===(pooled[0]?.id||passageId)?' selected':''}>${item.samplingAudit?.screening?'Pool '+(pooled.length-i)+' · ':''}${h(item.title)} · ${unitsFor(item).length} samples</option>`).join('')}</select></label>
    <div class="object-tabs"><button class="outline" type="button" id="c1-preview">Preview C1</button><button class="primary" type="button" id="c1-assign">${hosted?'Assign C1 to annotators':'Set up C1 assignment'}</button></div>
    <small class="hint" id="c1-info" role="status"></small>
    <div id="c1-followup" class="object-tabs" hidden><button class="outline small" id="c1-passes" type="button">Assign same pool for C2 and C3</button>
      <small class="hint">Compare saved labels in Assignments → Preview annotations on the C1 response.</small></div>
  </section>`);
  const material=() => sources.find(p=>p.id===$('c1-source').value);
  $('c1-source').onchange=()=>{
    const key=material()?.samplingAudit?.screening;
    $('c1-info').textContent=key
      ? Object.keys(key.methods).length+' methods · '+(key.ids.length-key.controls.length)+' unique candidates · '+key.controls.length+' controls'
      : 'Passage screening only. Method scores require a C1 pool.';
    $('c1-preview').disabled=$('c1-assign').disabled=!material();
    $('c1-followup').hidden=!key;
  };
  $('c1-source').onchange();
  $('c1-preview').onclick=()=>startCyclePreview([material()],{screening:true,iteration:1,criteria:c1Criteria,changes:'',mapping:{}});
  $('c1-assign').onclick=()=>createAnnotatorCopy(material(),true);
  $('c1-passes').onclick=()=>createAnnotatorCopy(material(),false);
  $('c1-pool').onclick=()=>samplingWorkspace(true);
  $('sampling-dashboard').onclick=openSamplingDashboard;
  setupAgreement(links);
  if (!hosted && !offlineProgressMigrated) void migrateOfflineProgress(links);
}

function assignmentProgressView({workflowDirection, total, finished, passCounts, lastSaved}) {
  const cycles = ['passes','cycles'].includes(workflowDirection) ? workflowOrders[workflowDirection] : [];
  const bar = (label, count) => `<div class="assignment-meter"><span>${label}</span>
    <progress aria-label="${label} saved" max="${Number(total)}" value="${Number(count) || 0}"></progress>
    <span>${Number(count) || 0} / ${Number(total)}</span></div>`;
  const meters = cycles.length ? cycles.map(key => bar(key, passCounts?.[key])).join('') : bar(workflowDirection==='screening'?'C1':'Samples',finished);
  return `<div class="assignment-progress">${meters}
    ${lastSaved ? `<small>Last saved ${h(new Date(lastSaved).toLocaleString())}</small>` : ''}</div>`;
}

function assignmentRows(links) {
  const statuses = {'not-started': 'Not started', 'in-progress': 'In progress', finished: 'Finished', awaiting: 'Awaiting return'};
  return links.length ? `<ul class="setup-list assignment-list">${links.map(({id, name, language, email, assignee, annotatorName, workflowDirection, iteration, status, finished, total, sampleProgress, passCounts, lastSaved}) => {
      const stateLabel = statuses[status] || (hosted ? statuses['not-started'] : statuses.awaiting);
      return `<li><div><strong>${h(assignmentTitle(name, language))}</strong><small>${h([annotatorName || assignee, email].filter(Boolean).join(' · ') || 'Unnamed annotator')}</small>${workflowDirection ? `<small>${iteration ? `Iteration ${h(iteration)} · ` : ''}${h(workflowOrderLabel(workflowDirection))}</small>` : ''}<span class="badge assignment-state ${status === 'finished' ? 'finished' : ''}">${stateLabel}</span>${total && (hosted || sampleProgress) ? `<small>${finished || 0} / ${total} samples complete</small>` : ''}</div>${hosted && total ? assignmentProgressView({workflowDirection, total, finished, passCounts, lastSaved}) : ''}<div class="object-tabs assignment-actions">${hosted ? `<button class="outline small" data-show-link="${h(id)}">Show link</button>` : ''}${hosted || status === 'finished' || status === 'in-progress' ? `<button class="outline small" data-response-id="${h(id)}" data-response-format="preview" aria-label="Preview annotations for ${h(name)}">Preview annotations</button><button class="outline small" data-response-id="${h(id)}" data-response-format="csv" aria-label="Download ${h(name)} responses as CSV">CSV</button><button class="outline small" data-response-id="${h(id)}" data-response-format="json" aria-label="Download ${h(name)} responses as JSON">JSON</button>` : ''}</div></li>`;
  }).join('')}</ul>` : '<p class="hint">Assignments appear here after you create them.</p>';
}

function renderSchemaEditor() {
  const category = schemaEdit.categories[schemaCategoryIndex];
  const categories = schemaEdit.categories.map(({id, name}, index) => `<button class="passage ${index === schemaCategoryIndex ? 'active' : ''}" data-schema-category="${index}" aria-pressed="${index === schemaCategoryIndex}"><span class="passage-number">${id}</span><strong>${h(name || 'Untitled category')}</strong></button>`).join('');
  $('schema-editor').innerHTML = `<div class="panel schema-toolbar"><label class="field">Schema name<input id="schema-name" value="${h(schemaEdit.name)}" maxlength="120"></label><div class="object-tabs"><button class="outline" id="wp3-pilot">WP3 pilot categories</button><button class="outline" id="import-schema-yaml">Import YAML</button><button class="outline" id="download-schema-yaml">Download YAML</button><button class="outline" id="cancel-schema">Cancel</button><button class="primary" id="save-schema">Save schema</button></div><p class="hint" id="schema-status" role="status" hidden></p></div>
    <div class="setup-grid schema-grid"><aside class="panel"><div class="panel-head"><h2>Categories</h2><button class="outline small" id="add-schema-category">+ Add category</button></div>${categories}</aside>
    <section class="panel"><div class="panel-head"><h2>Category and labels</h2>${category ? '<button class="quiet" id="remove-schema-category">Remove category</button>' : ''}</div>${category ? `<div class="schema-fields"><div class="schema-category-fields"><label class="field">Category name<input id="schema-category-name" maxlength="120" value="${h(category.name)}"></label><label class="field">Annotation level<select id="schema-category-level">${annotationLevels.map((level) => `<option ${level === category.level ? 'selected' : ''}>${h(level)}</option>`).join('')}</select></label></div>
    <datalist id="schema-parent-codes">${category.labels.filter(({code}) => code).map(({code}) => `<option value="${h(code)}"></option>`).join('')}</datalist>
    ${category.labels.map((label, index) => `<details class="schema-label" ${label.isNew ? 'open' : ''}><summary>${h(label.name || 'New label')} <code>${h(label.code)}</code></summary><div class="schema-fields"><div class="schema-category-fields"><label class="field">Label name<input data-schema-label="${index}" data-schema-field="name" value="${h(label.name)}" maxlength="120"></label><label class="field">Code<input data-schema-label="${index}" data-schema-field="code" value="${h(label.code)}" maxlength="80" ${label.isNew ? '' : 'readonly'}></label></div><label class="field">Description<textarea rows="2" maxlength="1000" data-schema-label="${index}" data-schema-field="description">${h(label.description)}</textarea></label><div class="schema-category-fields"><label class="field">Parent code (optional)<input list="schema-parent-codes" value="${h(label.parent)}" data-schema-label="${index}" data-schema-field="parent" maxlength="80"></label><button class="quiet" data-remove-schema-label="${index}">Remove label</button></div></div></details>`).join('')}
    <button class="outline" id="add-schema-label">+ Add label</button></div>` : '<p class="schema-fields">Add a category to start.</p>'}</section></div>`;
}

function schemaStatus(message) {
  $('schema-status').hidden = false;
  $('schema-status').textContent = message;
}

function importSchemaYaml() {
  dialog('Import YAML schema', `<label class="field">Upload a YAML file<input type="file" id="schema-yaml-file" accept=".yaml,.yml,text/yaml,application/yaml,application/x-yaml"></label><label class="field">YAML text<textarea name="yaml" id="schema-yaml-text" rows="9" spellcheck="false" maxlength="${yamlSizeLimit}" placeholder="Paste YAML here or choose a file above."></textarea></label><p class="hint">Include a schema name and categories. Quote numeric-looking IDs such as <code>"1.1"</code>. Use Download YAML in the editor for a template.</p><p class="hint" id="schema-yaml-status" role="status" hidden></p>`, 'Review schema', (options) => {
    const source = options.get('yaml');
    if (!source.trim()) return showError('Upload a YAML file or paste YAML text.');
    if (new TextEncoder().encode(source).length > yamlSizeLimit) return showError('Choose a YAML file up to 512 KB.');
    let input;
    try { input = jsyaml.load(source, {schema: jsyaml.CORE_SCHEMA, maxDepth: 20, maxAliases: 50}); }
    catch (error) {
      const location = error.mark ? ` at line ${error.mark.line + 1}, column ${error.mark.column + 1}` : '';
      return showError(`Invalid YAML${location}. ${error.reason || 'Check the structure and indentation.'}`);
    }
    const parsed = parseSchema(input);
    if (!parsed) return showError('Use a name and a list of categories with quoted IDs, names, levels, and labels. Labels need unique codes and names. Parent codes must refer to labels in the same category.');
    schemaEdit = sentenceSpanSchema(parsed);
    importedSchemaVersion = parsed.version;
    schemaCategoryIndex = 0;
    renderSchemaEditor();
    const remapped = parsed.categories.some(({level}) => !annotationLevels.includes(level));
    schemaStatus(`Loaded ${parsed.categories.length} ${parsed.categories.length === 1 ? 'category' : 'categories'}. ${remapped ? 'Paragraph levels were mapped to Sentence or Span. ' : ''}Review the draft, then select Save schema.`);
    return true;
  });
  const fileInput = $('schema-yaml-file');
  const text = $('schema-yaml-text');
  function showError(message) {
    const status = $('schema-yaml-status');
    status.hidden = false;
    status.textContent = message;
    return false;
  }
  fileInput.onchange = async () => {
    const file = fileInput.files[0];
    if (!file) return;
    if (file.size > yamlSizeLimit) return showError('Choose a YAML file up to 512 KB.');
    try {
      const source = await file.text();
      if (text.isConnected && $('modal').open && fileInput.files[0] === file) {
        text.value = source;
        $('schema-yaml-status').hidden = true;
      }
    } catch {
      if (text.isConnected && $('modal').open) showError('The YAML file could not be read. You can paste its contents instead.');
    }
  };
}

function downloadSchemaYaml() {
  const schema = parseSchema(schemaEdit);
  if (!schema) return schemaStatus('Complete the schema draft before downloading it.');
  const source = jsyaml.dump(schema, {lineWidth: 100});
  downloadFile(new Blob([source], {type: 'application/yaml;charset=utf-8'}), `${filenamePart(schema.name)}.yaml`);
}

function addSchemaCategory() {
  dialog('Add category', '<label class="field">Category name<input name="category" required maxlength="120"></label><label class="field">Chapter<select name="chapter"><option value="1">Speech object</option><option value="2">Discursive practices</option><option value="3">Speaker and audience</option></select></label><label class="field">Annotation level<select name="level">' + annotationLevels.map((level) => `<option>${h(level)}</option>`).join('') + '</select></label>', 'Add category', (options) => {
    const name = options.get('category').trim();
    if (!name) return false;
    const chapter = options.get('chapter');
    const used = [...schemaDefinition.categories, ...schemaEdit.categories, ...(state.retiredLabels || []).map(({section}) => ({id: section}))];
    const highest = Math.max(0, ...used.filter(({id}) => id.startsWith(`${chapter}.`)).map(({id}) => Number(id.split('.')[1])));
    schemaEdit.categories.push({id: `${chapter}.${highest + 1}`, name, level: options.get('level'), labels: []});
    schemaCategoryIndex = schemaEdit.categories.length - 1;
    renderSchemaEditor();
  });
}

function saveSchemaEdit() {
  const next = parseSchema({...schemaEdit, version: importedSchemaVersion || 'custom'});
  if (!next) {
    $('schema-status').hidden = false;
    $('schema-status').textContent = 'Give the schema, each category, and each label a name. Add at least one label per category, use unique codes, and choose valid parent codes within the same category.';
    return;
  }
  const model = buildSchemaModel(next);
  const retired = new Map((state.retiredLabels || []).map((label) => [label.code, label]));
  for (const label of schemaModel.codes) if (!model.order.has(label.code)) retired.set(label.code, label);
  state.retiredLabels = [...retired.values()];
  state.schemaDefinition = schemaDefinition = next;
  schemaModel = model;
  ({schema, codes, order} = model);
  availableSections = new Set(schema.map(([section]) => section));
  activeSection = null;
  schemaEdit = null;
  page = 'setup';
  save();
  render();
  assignmentStatus('Schema saved for new assignments.');
}

function filterPassages() {
  const term = $('passage-search').value.trim().toLowerCase();
  const buttons = $('passages').querySelectorAll('[data-passage]');
  for (const button of buttons) button.hidden = !button.querySelector('strong').textContent.toLowerCase().includes(term);
  $('no-passages').hidden = !term || Boolean($('passages').querySelector('button:not([hidden])'));
}

$('passage-search').oninput = filterPassages;
$('toggle-rail').onclick = () => {
  const collapsed = $('editor-panels').classList.toggle('collapsed');
  $('toggle-rail').setAttribute('aria-expanded', String(!collapsed));
  $('passage-list').hidden = collapsed;
};

function passageButtons() {
  return editorState().passages.map((item, index) => {
    const draft = editorState().readings[item.id]?.[reader];
    const done = isPassWorkflow() ? passReadyIn(item, cycleId()) : readyIn(item);
    const status = draft?.committed ? 'Finished' : `${done} / ${unitsFor(item).length} ready`;
    return `<button class="passage ${item.id === passageId ? 'active' : ''}" data-passage="${h(item.id)}" aria-pressed="${item.id === passageId}"><span class="passage-number">${done === unitsFor(item).length ? '✓' : String(index + 1).padStart(2, '0')}</span><span><strong>${h(item.title)}</strong><small>${status}</small></span></button>`;
  }).join('');
}

function renderSpans(text, start, end, ranges, clickable = false, selection = null) {
  const boundaries = selection ? [...ranges, selection] : ranges;
  const points = [...new Set([start, end, ...boundaries.flatMap((range) => [range.start, range.end]).filter((point) => point > start && point < end)])].sort((a, b) => a - b);
  return points.slice(0, -1).map((point, index) => {
    const fragment = h(text.slice(point, points[index + 1]));
    const content = selection && point >= selection.start && point < selection.end ? `<span class="pending-highlight">${fragment}</span>` : fragment;
    const active = ranges.filter((range) => range.start <= point && range.end > point);
    if (!active.length) return content;
    const families = [...new Set(active.map(({family}) => family))];
    const stripes = families.map((family, i) => `${colorPair(family)[0]} ${100 * i / families.length}% ${100 * (i + 1) / families.length}%`).join(',');
    const background = families.length === 1 ? colorPair(families[0])[0] : `linear-gradient(to bottom, ${stripes})`;
    const regionIds = [...new Set(active.map(({region}) => region).filter(Number.isInteger))];
    const regionAttrs = clickable && regionIds.length ? ` data-region-ids="${regionIds.join(',')}" class="region-mark${regionIds.includes(objectIndex) ? ' active' : ''}"` : '';
    return `<mark${regionAttrs} style="background:${background};--tag-line:${colorPair(families.at(-1))[1]}" title="${h([...new Set(active.map(({label}) => label))].join(' · '))}">${content}</mark>`;
  }).join('');
}

function labelRemovalAttributes(targetIndex, labelIndex, editable) {
  return editable ? ` data-label-target="${targetIndex}" data-label-index="${labelIndex}"` : '';
}

function renderTargets(current, editable) {
  const level = currentLevel();
  const active = labelTarget(current);
  const pending = active.index < 0 && active.selection?.anchor
    ? `<div class="target-card selected${level === 'Span' ? ' span-target' : ''}" style="${colorStyle('anchor')}"><strong class="target-button"><span class="target-kind">${h(level)}</span> “${h(targetName(active.item, active.index))}”</strong><span class="target-labels hint">Choose a label for this selection.</span></div>`
    : '';
  return `<section class="line-review" aria-labelledby="review-targets-title"><h3 id="review-targets-title">Labels on this ${unitName()}</h3><div class="target-list">${pending}${current.objects.map((stored, index) => {
    if (stored.kind === 'paragraph') return '';
    const show = current.kind === 'coded' || stored.kind === 'span-review';
    if (!show && index > 0) return '';
    const target = show ? stored : emptyObject();
    const {section} = codeInfo(target.codes[0]?.code);
    const scope = targetScope(target, index);
    const name = targetName(target, index);
    const caption = scope === 'region' || scope === 'sentence' ? `<span class="target-kind">${scope === 'region' ? 'Span' : 'Sentence'}</span> “${h(name)}”` : h(name);
    const targetLevel = labelMode(target);
    const canEdit = editable && targetLevel === level;
    const canRemoveLabel = editable && (canEdit || targetLevel === 'Sentence');
    const selected = index === active.index && targetLevel === level;
    return `<div class="target-card${targetLevel === 'Span' ? ' span-target' : ''}${selected ? ' selected' : ''}" style="${colorStyle(section)}"><button type="button" class="target-button" data-object="${index}" aria-pressed="${selected}" title="${h(name)}">${caption}</button>${canEdit && anchoredKinds.has(scope) && scope !== 'paragraph' ? `<button type="button" class="remove-target" data-remove-target="${index}" aria-label="Remove ${h(targetLevel.toLowerCase())} target ${h(name)}">×</button>` : ''}<div class="target-labels chips">${ordered(target.codes).map((entry) => {
      const {section: family, description} = codeInfo(entry.code);
      const labelIndex = target.codes.indexOf(entry);
      const removalHint = canRemoveLabel ? ' · Double-click to remove' : '';
      const evidenceCount = entry.evidence.length;
      return `<div class="chip label-chip" style="${colorStyle(family)}"><span${labelRemovalAttributes(index, labelIndex, canRemoveLabel)} title="${h(`${codeValue(entry)} · ${description}${removalHint}`)}">${h(labelName(entry))}${evidenceCount ? ` <small>· ${evidenceCount} span${evidenceCount === 1 ? '' : 's'}</small>` : ''}</span>${canRemoveLabel ? `<button type="button" data-remove-code="${labelIndex}" data-code-target="${index}" aria-label="Remove ${h(labelName(entry))} from ${h(name)}">×</button>` : ''}</div>`;
    }).join('') || `<span class="hint">${anchoredKinds.has(scope) ? 'Needs a label' : 'No labels applied'}</span>`}</div></div>`;
  }).join('')}</div></section>`;
}

function renderEditor() {
  const item = passage();
  const units = unitsFor(item);
  const current = unit();
  const draft = reading();
  $('editor-panels').classList.toggle('preview-single', Boolean(cyclePreview && editorState().passages.length === 1));
  $('inspector-title').textContent = 'Categories';
  $('attach').hidden = false;
  $('passages').innerHTML = passageButtons();
  filterPassages();
  $('passage-source').textContent = item.source;
  $('passage-title').textContent = item.title;
  const noun = unitName(item);
  const name = noun[0].toUpperCase() + noun.slice(1);
  $('passage-index').textContent = `${units.length} ${noun}${units.length === 1 ? '' : 's'}`;

  const {start, end} = units[unitIndex];
  const canGoNext = hasNextReview();
  const {start: contextStart, end: contextEnd, before, after} = contextForSample(item, unitIndex);
  const ranges = current.kind === 'coded' ? current.objects.flatMap(({name, anchor, kind, codes: labels}, index) => kind === 'paragraph' ? [] : [
    ...(anchor && ['region', 'sentence'].includes(kind) ? (labels.length ? ordered(labels).map((entry) => ({...anchor, family: codeInfo(entry.code).section, label: codeValue(entry), region: index})) : [{...anchor, family: 'anchor', label: 'Unlabeled selection', region: index}]) : []),
    ...(anchor && !anchoredKinds.has(kind) ? [{...anchor, family: 'anchor', label: name.trim() || `Object ${index + 1} anchor`}] : []),
    ...labels.flatMap((entry) => entry.evidence.map((range) => ({...range, family: codeInfo(entry.code).section, label: codeValue(entry)}))),
  ]) : [];
  let contextHtml = '';
  if (cycleId() === 'C3' && isPassWorkflow()) {
    if (currentCyclePlan().showC2Context !== false) {
      const context = c2Context(draft.units[unitIndex]?.C2, item.text);
      ranges.unshift(...context.ranges);
      contextHtml = context.html;
    }
  } else if (['C2', 'C3'].includes(cycleId())) {
    for (const span of draft.units[unitIndex]?.C2?.groupSpans || []) {
      ranges.push({...span, family: 'anchor', label: 'C2 · Group span'});
    }
  }
  $('reading').innerHTML = `
    <nav class="unit-bar" aria-label="${name} navigation"><button class="outline small" data-step="-1" aria-label="Previous sample" ${adjacentSample(-1) ? '' : 'disabled'}>‹ Previous</button><form id="jump-form"><label for="jump-unit">${name}</label><input id="jump-unit" type="number" min="1" max="${units.length}" value="${unitIndex + 1}" required><button class="small outline" title="Jump to ${noun}">Go</button></form>${canGoNext ? '<button class="outline small" data-step="1">Save and Next</button>' : ''}</nav>
    ${sourceDetails(units[unitIndex])}
    <div class="sample"><div class="sample-head"><h3 tabindex="-1" id="sample-title">${name} ${unitIndex + 1} of ${units.length}</h3><span class="badge" id="sample-status">${current.kind === 'skipped' ? 'Skipped' : current.kind === 'null' ? 'No relevant group' : current.kind === 'none' ? 'No applicable label' : complete(current) ? 'Labeled' : current.kind ? 'Needs labels' : 'Unlabeled'}</span></div><div class="reading-label">Original statement <span>${cycleId() === 'C1' ? 'Read for relevance' : 'Annotate here'}</span></div><div dir="auto" class="sentence-text sample-text"${practice ? ' lang="de"' : ''} data-surface="sample" data-start="${start}">${renderSpans(item.text, start, end, ranges, true, selectionTarget()?.anchor)}</div>
      <div id="selection-actions" class="selection-actions" hidden><span class="badge" id="selection-level"></span><span id="selection-quote"></span><button type="button" class="quiet" id="clear-selection">Clear highlight</button></div>
    </div>
    ${contextHtml}
    ${modernWording(item, units[unitIndex])}
    <section class="context" aria-labelledby="context-heading"><div class="context-heading"><h3 id="context-heading">Discourse context</h3><span>${before} before · ${after} after</span></div>
      ${before || after ? `<div dir="auto" class="sentence-text context-text" data-surface="context" data-start="${contextStart}">${renderSpans(item.text, contextStart, start, ranges)}<span class="context-focus">${renderSpans(item.text, start, end, ranges)}</span>${renderSpans(item.text, end, contextEnd, ranges)}</div>` : '<p class="context-text hint">No surrounding text for this sample.</p>'}
    </section>`;
  $('jump-form').onsubmit = (event) => { event.preventDefault(); goToUnit(Number($('jump-unit').value) - 1); };
  renderSelectionStatus();
  renderAnnotation(current, draft);
  if (practice) renderPracticeGuide();
}

function renderAnnotation(current, draft) {
  const done = isPassWorkflow() ? passCount(cycleId()) : totalReady();
  const count = totalUnits();
  const {item, selection} = labelTarget(current);
  const mode = labelMode(item);
  const stage = currentLevel();
  const locked = draft.committed || stage !== mode;
  const disabled = locked ? 'disabled' : '';
  const sections = locked ? new Set() : enabledSections(mode);
  if (!sections.has(activeSection)) activeSection = sections.size === 1 ? [...sections][0] : null;
  const issueList = current.issues.map(({rule, note}, index) => `<li><div><strong>${h(rule)}</strong><p>${h(note)}</p></div><button class="icon" data-remove-issue="${index}" aria-label="Remove ambiguity note" ${disabled}>×</button></li>`).join('');
  const objectDetails = current.kind === 'coded' ? `<div class="object-details"><label class="field">Speech object <span class="hint">${current.objects.length === 1 ? 'Optional name' : 'Name or attach an anchor for each object'}</span><input id="object-name" value="${h(item.name)}" placeholder="e.g. women who came as refugees" ${disabled}></label>
    ${item.anchor && !anchoredKinds.has(item.kind) ? `<div class="span-entry">Object anchor: ${h(passage().text.slice(item.anchor.start, item.anchor.end))} <button class="quiet" id="remove-anchor" ${disabled}>Remove</button></div>` : ''}
    ${objectIndex > 0 && !anchoredKinds.has(item.kind) ? `<button class="quiet" id="remove-object" ${disabled}>Remove this object</button>` : ''}
    ${item.codes.flatMap((entry, c) => entry.evidence.map((range, e) => `<div class="span-entry"><strong>${h(codeValue(entry))}</strong> “${h(passage().text.slice(range.start, range.end))}” <button class="quiet" data-evidence="${c},${e}" ${disabled}>Remove</button></div>`)).join('')}</div>` : '';
  $('annotation').innerHTML = `<div class="annotation-body">
    ${renderWorkflow()}
    ${renderTargets(current, !draft.committed)}
    ${draft.committed ? '' : `<div class="label-picker">${stage ? `<label class="field"><span class="sr-only">Search ${stage.toLowerCase()} labels</span><input id="label-search" type="search" value="${h(labelQuery)}" placeholder="Search ${stage.toLowerCase()} labels" autocomplete="off" aria-controls="label-results"></label>` : ''}<div class="category-groups">${categoryGroups(cycleSections())}</div><div id="label-results"></div></div>`}
    ${inferenceInputs(current, !stage || draft.committed)}
    <details class="annotation-tools" ${annotationToolsOpen ? 'open' : ''}><summary>Speech objects and notes</summary><div class="annotation-tools-body">
    <label class="field">Notes<textarea id="annotation-notes" rows="3" maxlength="3000" placeholder="Quote the evidence or note an ambiguity in context." ${!stage || draft.committed ? 'readonly' : ''}>${h(current.notes)}</textarea></label>
    ${selection || locked ? '' : ['null', 'none'].includes(current.kind) ? `<div class="decision"><span>${current.kind === 'null' ? 'No relevant group' : 'No applicable label'}</span><button data-kind="" ${disabled}>Clear decision</button></div>` : objectDetails}
    ${!selection && !locked && current.kind === 'coded' && stage === 'Sentence' ? `<div class="decision"><button id="add-object">+ Split object</button>${!cycleId() && scoped ? '<button data-kind="none">Mark no applicable label</button>' : ''}</div>` : ''}
    ${issueList ? `<div class="issues"><ul>${issueList}</ul></div>` : ''}</div></details></div>`;
  $('sample-action-bar').innerHTML = `
      <div class="action-bar-info"><div id="progress"><progress aria-label="Samples ready" max="${count}" value="${done}"></progress><span>${isPassWorkflow() ? cycleId() + ' · ' : ''}${done} of ${count} ready</span></div><button type="button" class="outline small" id="keyboard-shortcuts" aria-haspopup="dialog" aria-keyshortcuts="?">Keyboard shortcuts <kbd>?</kbd></button></div>
      <div class="queue-actions">
        <button class="outline clear-annotations" id="clear-annotations" ${draft.committed || !hasAnnotations(current) ? 'disabled' : ''}>Clear annotations</button>
        ${practice
          ? '<div class="sample-actions"><button class="outline" id="practice-save">Save</button><button class="primary" id="practice-next">Save and Next</button></div>'
          : `<div class="sample-actions">
              ${cycleId() ? '' : `<button class="outline" id="irrelevant-sample" aria-pressed="${current.kind === 'null'}" title="${current.kind === 'null' ? 'Clear the irrelevant decision' : 'Mark this sample as having no relevant group and save it'}" ${draft.committed ? 'disabled' : ''}>${current.kind === 'null' ? '✓ Irrelevant' : 'Irrelevant'}</button>`}
              <button class="outline" id="skip-sample" ${draft.committed || !canSkipSample(current) ? 'disabled' : ''}>Skip</button>
              <button class="${hasNextReview() ? 'outline' : 'primary'}" title="Save and stay on this sample" id="save-sample" ${draft.committed ? 'disabled' : ''}>Save</button>
              ${hasNextReview() ? '<button class="primary" id="save-next">Save and Next</button>' : ''}
            </div>`}
      </div>`;
  for (const group of $('annotation').querySelectorAll('[data-group]')) {
    group.ontoggle = () => {
      if (!group.isConnected) return;
      if (group.open) closedGroups.delete(group.dataset.group);
      else closedGroups.add(group.dataset.group);
    };
  }
  $('annotation').querySelector('.annotation-tools').ontoggle = (event) => { annotationToolsOpen = event.currentTarget.open; };
  if (!draft.committed) renderLabelResults();
  if (cycleId()) renderCycle(current);
}

const closedGroups = new Set();
function categoryGroups(sections) {
  return ['Speech object', 'Discursive practices', 'Speaker and audience'].map((chapter, index) => {
    const families = schema.filter(([section]) => section.startsWith(`${index + 1}.`) && sections.has(section));
    if (!families.length) return '';
    return `<details class="category-group" data-group="${index}" ${closedGroups.has(index) ? '' : 'open'}><summary>${chapter}</summary><div class="category-grid">${families.map(([section, title, level]) => `<button title="${h(level)}" data-category="${section}" style="${colorStyle(section)}" aria-pressed="${section === activeSection}" aria-controls="label-results">${h(title)} <span class="sr-only category-level">${h(level)}</span></button>`).join('')}</div></details>`;
  }).join('');
}

function renderLabelResults() {
  const words = labelQuery.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const query = words.join(' ');
  const current = unit();
  const {item} = labelTarget(current);
  const stage = currentLevel();
  const mode = labelMode(item);
  const sections = stage === mode ? enabledSections(stage) : new Set();
  const spanReview = item.kind === 'span-review';
  const allowed = codes.filter(({section, isNone}) => sections.has(section) && (!spanReview || isNone));
  const results = words.length ? allowed.filter(({code, name, family, description}) => {
    const text = `${code} ${wp3DisplayCodes.get(code)||''} ${name} ${family} ${description}`.toLowerCase();
    return words.every((word) => text.includes(word));
  }).sort((a, b) => {
    const rank = ({code}) => code.toLowerCase() === query ? 0 : code.toLowerCase().startsWith(query) ? 1 : 2;
    return rank(a) - rank(b);
  }) : allowed.filter(({section}) => section === activeSection).sort((a, b) => Number(Boolean(b.isNone)) - Number(Boolean(a.isNone)));
  const title = words.length ? `${results.length} ${results.length === 1 ? 'match' : 'matches'} across available categories` : results[0]?.family;
  const applied = new Set(current.kind === 'coded' || spanReview ? item.codes.map(({code}) => code) : []);
  const finished = completedSampleProgress(sampleProgress());
  let empty = words.length ? 'No matching labels for this target.' : 'Choose a category to see its labels.';
  if (!stage) empty = finished ? 'This sample is complete. Choose a category to review its labels.' : 'Choose a category or highlight text to get started.';
  const tip = spanReview ? '<p class="hint span-review-tip">Choose None for a category across this sample, or highlight text to label an individual span.</p>' : '';
  const cards = results.map(({code, name, family, description, section, isNone}) => {
    const chosen = applied.has(code);
    const short = wp3DisplayCodes.get(code);
    const badge = isNone ? `<span>${h(family)}</span>` : `<code title="${h(code)}">${h(short || code)}</code>`;
    const help = spanReview ? `No ${family.toLowerCase()} span applies in this sample.` :
      isNone && allowed.some(label=>label.section===section && label.code==='wp3.reference.absent')
        ? 'No label fits. Use Absent group when the context shows no group is invoked.' : description;
    return `<button class="label-option ${chosen ? 'applied' : ''}" data-code="${h(code)}" ${isNone ? `aria-label="None for ${h(family)}"` : ''} style="${colorStyle(section)}"><strong>${chosen ? '✓ ' : ''}${h(name)} ${badge}</strong><span>${h(help)}</span></button>`;
  });
  $('label-results').innerHTML = tip + (results.length ? `<div class="results-heading"><h3>${h(title)}</h3>${words.length ? '' : `<span class="badge">${h(results[0].level)}</span>`}</div><div class="label-options">${cards.join('')}</div>` : `<p class="category-empty">${empty}</p>`);
}

function dialog(title, body, submitLabel, onSubmit) {
  const modal = $('modal');
  modal.innerHTML = `<form><div class="panel-head"><h2 id="modal-title">${h(title)}</h2><button class="icon" type="button" aria-label="Close dialog">×</button></div><div class="modal-body">${body}</div><div class="panel-foot"><button type="submit" class="primary">${h(submitLabel)}</button></div></form>`;
  modal.querySelector('.icon').onclick = () => modal.close();
  modal.querySelector('form').onsubmit = (event) => {
    event.preventDefault();
    if (onSubmit(new FormData(event.currentTarget)) !== false) modal.close();
  };
  modal.showModal();
}

const practicePassage = {
  id: 'german-practice',
  title: 'Bundestag example',
  source: 'Robin Wagener · PPC German Bundestag sample',
  text: 'Das Leid der Menschen, die Schicksale der Soldaten, die Folgen für Europas Sicherheit – all das spielt bei der AfD keine Rolle, wenn „Radio Moskau“ wieder seine Propaganda auf den Frequenzen der AfD sendet.',
};
const practicePhrase = '„Radio Moskau“';
const practiceSchema = {
  name: defaultSchema.name,
  categories: sentenceSpanSchema(defaultSchema).categories.filter(({id}) => id === '2.2' || id === '2.4'),
};

function showTutorial() {
  if(screeningOnly()){
    dialog('C1 · Sampling evaluation',`<p>${h(currentCyclePlan().criteria)}</p>
      <p>Read the original statement and its context. Rate relevance separately from the presence of bias. A relevant example may challenge a stereotype.</p>
      <p>Answer all five questions. Choose Uncertain when the evidence is ambiguous. Save and Next moves to the next unfinished sentence.</p>`,
      'Begin screening',()=>{try{localStorage.setItem(tutorialKey,'1');}catch{}});
    return;
  }
  $('quick-start').focus({preventScroll: true});
  const {text, source} = practicePassage;
  const [before, after] = text.split(practicePhrase);
  dialog('Quick start', `
    <section id="tutorial-instructions" aria-labelledby="tutorial-instructions-title">
      ${isPassWorkflow() ? '<p class="hint">Save groups and spans for every sample in C2. Then return to the first sample for C3 and review othering, reasoning, topoi, stance, speaker and audience.</p>' : cycleId() ? '<p class="hint">Your assignment uses three screenings per sample. Save relevance in C1, groups and spans in C2, then speech acts in C3. The practice example below teaches the labeling tools separately.</p>' : ''}
      <h3 id="tutorial-instructions-title" tabindex="-1">One sentence, two ways to label it</h3>
      <blockquote lang="de">${h(before)}<strong>${h(practicePhrase)}</strong>${h(after)}</blockquote>
      <p class="hint">${h(source)}</p>
      <ol class="tutorial-steps">
        <li><strong>Sentence.</strong> Choose <strong>Stance → Negative</strong>. The app picks Sentence for you. The speaker criticizes the AfD, so the label goes on the whole sentence.</li>
        <li><strong>Span.</strong> Highlight <strong lang="de">${h(practicePhrase)}</strong> to switch to Span automatically. Then choose <strong>Reasoning → Metaphor or symbolism</strong> for those words.</li>
        <li>Review your labels in <strong>Categories</strong>. Choose <strong>Save</strong> to stay here or <strong>Save and Next</strong> to advance. Press <kbd>?</kbd> for keyboard shortcuts.</li>
      </ol>
    </section>`, 'Continue to annotation', () => {});
  const submit = $('modal').querySelector('[type=submit]');
  submit.insertAdjacentHTML('beforebegin', '<button class="outline small" type="button" id="try-example">Try this example</button>');
  submit.insertAdjacentHTML('beforebegin', '<button class="outline small" type="button" id="tutorial-tour">Get to know the interface</button>');
  $('tutorial-tour').onclick = () => {
    $('modal').close();
    startInterfaceTour();
  };
  $('try-example').onclick = () => {
    $('modal').close();
    startPractice();
  };
  $('tutorial-instructions-title').focus();
  if (assignment) {
    try { localStorage.setItem(tutorialKey, '1'); } catch { /* Quick Start remains available from the workspace. */ }
  }
}

function showKeyboardShortcuts() {
  const keys = [
    [['1'], 'Choose Sentence mode'],
    [['2'], 'Choose Span mode'],
    [['/'], 'Find a label'],
    [['↓'], 'Focus the first matching label from search'],
    [['Enter'], 'Apply the first matching label from search'],
    [['Esc'], 'Clear the text highlight'],
    [['Ctrl / ⌘', 'Enter'], practice ? 'Save practice' : cycleId() ? 'Save the current cycle' : 'Save the current sample'],
    ...(practice ? [] : [
      [['Ctrl / ⌘', 'Shift', 'Enter'], cycleId() ? 'Save and advance to the next cycle or sample' : 'Save and go to the next sample'],
      [['P'], 'Go to the previous sample'],
      [['N'], 'Save and advance'],
      ...(cycleId() ? [] : [[['Shift', 'S'], 'Skip an unlabeled sample']]),
    ]),
    [['?'], 'Open keyboard shortcuts'],
  ];
  dialog('Keyboard shortcuts', `<dl class="shortcut-list">${keys.map(([combo, description]) =>
    `<dt>${combo.map((key) => `<kbd>${h(key)}</kbd>`).join(' + ')}</dt><dd>${h(description)}</dd>`).join('')}</dl>`, 'Done', () => {});
}

function startPractice() {
  const previous = {passageId, unitIndex, objectIndex, selectedText, labelQuery, activeSection, annotationToolsOpen,
    schemaDefinition, schemaModel, schema, codes, order, availableSections};
  practice = {previous, state: {passages: [practicePassage], readings: {}}};
  schemaDefinition = practiceSchema;
  schemaModel = buildSchemaModel(schemaDefinition);
  ({schema, codes, order} = schemaModel);
  availableSections = new Set(schema.map(([section]) => section));
  activeSection = null;
  passageId = practicePassage.id;
  document.querySelector('.top').inert = true;
  goToUnit(0, false);
  $('practice-heading').focus();
  $('practice-guide').scrollIntoView({block: 'start'});
}

function finishPractice(completed = false) {
  const previous = practice.previous;
  practice = null;
  ({passageId, unitIndex, objectIndex, selectedText, labelQuery, activeSection, annotationToolsOpen,
    schemaDefinition, schemaModel, schema, codes, order, availableSections} = previous);
  document.querySelector('.top').inert = false;
  window.getSelection()?.removeAllRanges();
  render();
  if (completed) $('reading-status').textContent = 'You can now annotate your assignment.';
  $('sample-title').focus();
}

function savePractice() {
  practice.savedSample = JSON.stringify(unit());
  renderPracticeGuide();
  $('reading-status').textContent = 'Practice draft saved. Choose Save and Next whenever you’re ready.';
}

function renderPracticeGuide() {
  const count = unit().objects.filter(({kind, codes}) => kind === 'region' && codes.length).length;
  const status = `${count} practice ${count === 1 ? 'span' : 'spans'} labeled.`;
  $('practice-count').textContent = practice.savedSample ? `${status} Draft saved.` : status;
}

$('practice-select').onclick = () => {
  const start = practicePassage.text.indexOf(practicePhrase);
  selectedText = {start, end: start + practicePhrase.length};
  chooseLevel('Span');
  $('label-results').querySelector('[data-code]')?.focus();
};
$('practice-exit').onclick = () => finishPractice();

$('quick-start').onclick = showTutorial;

const deviceTheme = matchMedia('(prefers-color-scheme: dark)');
let preferredTheme;
try { preferredTheme = localStorage.getItem('histobias-theme'); } catch { /* Storage is optional. */ }
function applyTheme() {
  const dark = preferredTheme ? preferredTheme === 'dark' : deviceTheme.matches;
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $('theme').title = dark ? 'Switch to light mode' : 'Switch to dark mode';
  $('theme').setAttribute('aria-label', $('theme').title);
}
$('theme').onclick = () => {
  preferredTheme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  applyTheme();
  try { localStorage.setItem('histobias-theme', preferredTheme); } catch { /* Use for this session. */ }
};
deviceTheme.addEventListener('change', applyTheme);
applyTheme();

let interfaceTour;
function startInterfaceTour() {
  if (interfaceTour) return;
  const pages = {
    setup: [
      ['#add-passage', 'Bring in your text', 'Paste text, select several TXT files or upload a CSV. Review each sample with its surrounding context before adding it.'],
      ['.sources button', 'Preview a passage', 'Open a passage to see the text and try labeling it before assigning it.'],
      ['[data-preview-cycles]', 'Preview C2 and C3', 'Try both passes on a passage and inspect the resulting data. Preview answers are discarded when you leave.'],
      ['#edit-schema', 'Choose your labels', 'Review the categories and decide which labels apply to a sentence or a shorter span.'],
      ['#share-copy', 'Create an assignment', hosted ? 'Choose passages and categories, then create a private link for your annotator.' : 'Choose passages and categories, then download an individual HTML file for your annotator.'],
      ['#import-offline-responses', 'Collect responses', 'Import the JSON file an annotator returns to update their progress.'],
      ['#edit-tab', 'Explore annotation', 'Open Annotate and start this tour again for a walkthrough of the reading and labeling tools.']
    ],
    edit: [
      ['.sample-text', 'Read the sample', 'This is the text to label. The context below helps you interpret it.'],
      ['#passage-search', 'Find a passage', 'Search by title or use the panel button to make more space for reading.'],
      ['.modern-wording', 'Compare wording', 'Use the modern version for interpretation. Select evidence in the original statement.'],
      ['.unit-bar', 'Move between samples', 'Save and Next saves before advancing. Use Previous or enter a number and choose Go to revisit a sample.'],
      screeningOnly()?['#cycle-panel','C1 · Sampling evaluation','Judge relevance and answer each question independently using the original statement and context.']:['#cycle-panel', 'Three screenings per sample', 'Assess relevance, identify groups and spans, then review speech acts. Save each cycle before moving to the next.'],
      ['.workflow-modes', 'Choose what to label', 'Choose Sentence for the whole sentence. Highlight specific words in the text to switch to Span.'],
      ['.category-groups', 'Find a label', 'Open a category to see its labels. After choosing a mode you can also search by label or code.'],
      ['.line-review', 'Check your annotations', 'Review the labels attached to the whole sample and each highlighted phrase here.'],
      ['.sample-actions', 'Save your work', screeningOnly()?'Save and Next finds the next unscreened sentence. This assignment ends after C1.':isPassWorkflow() ? 'Save stays here. Save and Next finds unfinished samples across all passages. C3 opens once all C2 responses are saved.' : cycleId() ? 'Save keeps this screening open. Save and Next saves and advances to the next cycle or sample.' : practice ? 'Use Save to review your practice or Save and Next to leave the example.' : 'Save stays here. Save and Next saves before advancing. Irrelevant records no relevant group. Skip leaves the sample unlabeled.'],
      ['#guide-tab', 'Look up a definition', 'Search the codebook for categories, codes and descriptions.'],
      ['#export', 'Download responses', 'Export your annotations as CSV or JSON. For an offline assignment, return the entire collection as JSON.']
    ],
    guide: [
      ['.guide .panel-head', 'Review the rules', 'Start with the guidelines for interpreting the labels.'],
      ['.guide input', 'Find a definition', 'Search by category, code or wording in a description. Clear the search to browse all categories.'],
      ['#edit-tab', 'Return to your passage', 'Go back to Annotate to continue working.']
    ],
    schema: [
      ['#schema-editor aside', 'Organize categories', 'Choose a category to edit or add a new one.'],
      ['.schema-category-fields', 'Set the annotation level', 'Decide whether labels apply to a sentence, a span or both.'],
      ['.schema-label', 'Edit label details', 'Expand a label to review its name, description and parent. Save the schema before creating new assignments.']
    ]
  };
  const steps = pages[page].map(([selector, title, intro]) => ({
    element: document.querySelector(selector), title, intro
  })).filter(step => step.element?.getClientRects().length);
  const finish = () => {
    interfaceTour = null;
    $('interface-tour').focus({preventScroll: true});
  };
  interfaceTour = introJs.tour().setOptions({
    steps, showProgress: true, showBullets: false, disableInteraction: true,
    nextLabel: 'Next', prevLabel: 'Back', doneLabel: 'Finish', overlayOpacity: .52,
    tooltipClass: 'workspace-tour', scrollToElement: true
  }).onExit(finish).onComplete(finish);
  interfaceTour.start();
}
$('interface-tour').onclick = startInterfaceTour;

function captureSelection() {
  if (cycleId() === 'C1') return;
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || reading().committed) return;
  const previous = selectionTarget();
  const range = selection.getRangeAt(0);
  const offset = (node, index) => {
    const element = (node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement)?.closest('.sentence-text');
    if (!element) return null;
    const prefix = document.createRange();
    prefix.selectNodeContents(element);
    prefix.setEnd(node, index);
    return { position: Number(element.dataset.start) + prefix.toString().length, surface: element.dataset.surface };
  };
  const first = offset(range.startContainer, range.startOffset);
  const last = offset(range.endContainer, range.endOffset);
  const refresh = () => {
    const current = selectionTarget();
    const level = current && labelMode(current);
    const modeChanged = level && supportsMode(level) && currentLevel() !== level;
    if (modeChanged) {
      saveableProgress().activeLevel = level;
      objectIndex = 0;
      labelQuery = '';
      save();
    }
    renderSelectionStatus();
    if (!modeChanged && previous?.kind === current?.kind && previous?.anchor.start === current?.anchor.start && previous?.anchor.end === current?.anchor.end) return;
    $('reading').querySelectorAll('.pending-highlight').forEach((part) => part.classList.remove('pending-highlight'));
    const draft = reading();
    renderAnnotation(unit(), draft);
  };
  if (!first || !last || first.surface !== last.surface) {
    selectedText = null;
    refresh();
    $('reading-status').textContent = selection.anchorNode?.parentElement?.closest('.modern-wording')
      ? 'Modern wording is for reference. Highlight the original statement to annotate it.'
      : 'Keep the highlight within the current sample.';
    return;
  }
  const {position: start} = first;
  const {position: end} = last;
  if (start >= end) return;
  const quote = passage().text.slice(start, end);
  selectedText = quote.trim() ? {start: start + quote.length - quote.trimStart().length, end: start + quote.trimEnd().length} : null;
  refresh();
}

function renderSelectionStatus() {
  const draft = reading();
  const selection = selectionTarget();
  const stage = currentLevel();
  const target = unit().objects[objectIndex];
  $('selection-actions').hidden = !selection;
  $('attach').disabled = draft.committed || labelMode(target) !== stage || unit().kind !== 'coded' || !selectedText;
  if (selection) {
    const mode = labelMode(selection);
    const evidence = mode === 'Span' && stage === 'Sentence';
    $('selection-level').textContent = evidence ? 'Phrase highlighted' : `${mode} selected`;
    $('selection-quote').textContent = `“${passage().text.slice(selection.anchor.start, selection.anchor.end)}”`;
    $('reading-status').textContent = evidence ? 'Sentence mode applies labels to the sentence. Keep the highlighted phrase as evidence where the label allows it.' :
      stage === mode ? `${mode} mode is active. Choose a category to label the highlighted text.` :
      `This assignment has no ${mode.toLowerCase()} labels.`;
  } else {
    $('reading-status').textContent = draft.committed ? 'Finished · your responses are ready to download' :
      selectedText ? 'Keep the highlight within the current sample.' :
      objectIndex > 0 && labelMode(target) === stage ? 'Choose a category to edit the labels on this target.' :
      stage === 'Sentence' ? 'Choose a category to label the whole sample.' :
      stage === 'Span' ? 'Drag across the words you want to label.' :
      completedSampleProgress(sampleProgress()) ? '' : 'Highlight words to switch to Span automatically, or choose a category.';
  }
}

function attachEvidence() {
  if (!selectedText || reading().committed || unit().kind !== 'coded') return;
  const range = selectedText;
  const object = unit(true).objects[objectIndex];
  if (labelMode(object) !== currentLevel()) return;
  const targets = object.codes.map((entry, index) => ({entry, index})).filter(({entry}) => !codeInfo(entry.code).isNone && canAttach(range, codeInfo(entry.code).level));
  const canAnchor = !anchoredKinds.has(object.kind) && object.kind !== 'span-review' && canAttach(range, 'Sentence + span');
  const quote = passage().text.slice(range.start, range.end);
  if (!canAnchor && !targets.length) {
    $('reading-status').textContent = `Select text within the active ${unitName()} or a paragraph-level code’s paragraph.`;
    return;
  }
  dialog('Attach evidence', `<blockquote>${h(quote)}</blockquote><label class="field">Attach to<select name="target">${canAnchor ? '<option value="anchor">Speech object anchor</option>' : ''}${targets.map(({entry, index}) => `<option value="${index}">${h(codeValue(entry))}</option>`).join('')}</select></label>`, 'Attach', (data) => {
    const target = data.get('target');
    if (target === 'anchor') object.anchor = range;
    else {
      addEvidence(object.codes[Number(target)], range);
    }
    update();
  });
}

function canAttach(range, level) {
  if (!range || !hasSpanLevel(level)) return false;
  const bounds = unitsFor(passage())[unitIndex];
  return range.start >= bounds.start && range.end <= bounds.end;
}

function addEvidence(entry, range) {
  if (!entry.evidence.some(({start, end}) => start === range.start && end === range.end)) entry.evidence.push(range);
}

function update(level = currentLevel()) {
  selectedText = null;
  markCurrentUnreviewed(level);
  save();
  render();
}

function markCurrentUnreviewed(level = currentLevel()) {
  if (cycleId()) invalidateCycle();
  if (!level) return;
  const progress = saveableProgress();
  progress.saved = false;
  progress.completed = progress.completed.filter((stage) => stage !== level);
}

function pruneEmptySpanReview(current) {
  const index = current.objects.findIndex((item) => item.kind === 'span-review' && !item.codes.length);
  if (index >= 0) {
    current.objects.splice(index, 1);
    if (objectIndex === index) objectIndex = 0;
    else if (objectIndex > index) objectIndex -= 1;
  }
  if (current.kind === 'coded' && !labeledTargets(current).length && !current.objects.some(({kind}) => kind === 'paragraph')) current.kind = '';
}

function removeLabel(targetIndex, labelIndex) {
  if (reading().committed) return;
  const current = unit();
  const target = current.objects[targetIndex];
  if (!target || (current.kind !== 'coded' && target.kind !== 'span-review')) return;
  const level = labelMode(target);
  if (level !== 'Sentence' && level !== currentLevel()) return;
  const labels = target.codes;
  const removed = labels?.[labelIndex];
  if (!removed) return;
  labels.splice(labelIndex, 1);
  pruneEmptySpanReview(current);
  update(level);
  $('reading-status').textContent = `Removed ${labelName(removed)}.`;
}

function clearAnnotations() {
  if (cycleId()) return clearCycle();
  const draft = reading();
  const noun = unitName();
  const target = draft.units[unitIndex];
  if (draft.committed || !target) return;
  dialog(`Clear annotations on this ${noun}?`, `<p>Remove the sentence and span labels, decision, and notes from this ${noun}.</p>`, 'Clear annotations', () => {
    const historical = target.objects.filter((item) => item.kind === 'paragraph');
    if (historical.length) draft.units[unitIndex] = {...emptyUnit(), kind: 'coded', objects: [emptyObject(), ...historical]};
    else delete draft.units[unitIndex];
    resetSampleProgress();
    goToUnit(unitIndex);
    $('reading-status').textContent = `Annotations cleared for this ${noun}.`;
  });
}

function clearSelection() {
  window.getSelection()?.removeAllRanges();
  selectedText = null;
  renderEditor();
}

function renderCodebook() {
  const search = document.createElement('input');
  search.type = 'search';
  search.placeholder = 'Search categories, codes and descriptions';
  search.setAttribute('aria-label', search.placeholder);
  search.oninput = () => {
    const term = search.value.trim().toLowerCase();
    const groups = $('codebook').querySelectorAll('details');
    for (const group of groups) {
      group.hidden = !group.textContent.toLowerCase().includes(term);
      group.open = Boolean(term) && !group.hidden;
    }
    empty.hidden = Array.from(groups).some(group => !group.hidden);
  };
  const empty = document.createElement('p');
  empty.textContent = 'No matching categories';
  empty.hidden = true;
  $('codebook').innerHTML = `<div class="panel guide"><div class="panel-head"><div><div class="eyebrow">Annotation guidelines</div><h2>Core rules</h2></div><button class="outline small" data-wp3-guide>WP3 worked example</button><span class="badge">${codes.length - schema.length} schema labels</span></div><div class="guide-rules"><p><strong>Read for context.</strong> Distinguish the speaker’s own position from quoted or challenged views. Assess sentiment, access to resources and bias separately where the schema supports them.</p><p>Apply null where gender or immigration status is irrelevant. Gendered titles and pronouns alone receive null unless they invoke exclusionary practices or discourse.</p><p>Use the category’s None response when you reviewed it and its labels do not apply.</p><p>Split unrelated groups into separate speech objects. Apply all relevant codes to dense wording and stack labels in chapter order. Detailed codes can be collapsed into their containers.</p><p>Apply codes liberally in ambiguous cases, with extra care. Use <code>im Dogwh</code> only when certain. Record recurring motifs and proposed topoi in the guideline notes.</p></div><div class="guide-rules">${schema.map(([section, title, level, entries]) => `<details><summary>${section} ${title} <span class="badge">${level}</span></summary><dl>${entries.map(([code, description]) => `<dt>${h(code)}</dt><dd>${h(description)}</dd>`).join('')}</dl></details>`).join('')}</div></div>`;
  const rules = $('codebook').querySelector('.guide-rules:last-child');
  if (['1.5','1.5+implicit-v1'].includes(schemaDefinition.version)) {
    rules.insertAdjacentHTML('afterbegin', guidelineSections.map(([title, body]) =>
      `<details><summary>${h(title)} <span class="badge">Guidelines v1.5</span></summary><div class="guideline-text">${h(body)}</div></details>`).join(''));
  }
  rules.prepend(search, empty);
}

function addCode(code) {
  if (!order.has(code) || reading().committed) return;
  const {level, section, family, isNone} = codeInfo(code);
  const {item, selection} = labelTarget();
  if (labelMode(item) !== currentLevel() || !cycleSections().has(section) || !allowsLevel(level, labelMode(item))) return;
  const spanReview = item.kind === 'span-review';
  if (spanReview && !isNone) return;
  const concreteInCategory = (label) => codeInfo(label.code).section === section && !codeInfo(label.code).isNone;
  const sample = unit();
  if (spanReview && sample.kind === 'coded' && sample.objects.some((target) => target.kind === 'region' && target.codes.some(concreteInCategory))) {
    $('reading-status').textContent = `${family} already has labeled spans in this sample. Review those spans to change this category.`;
    return;
  }
  const searchFocused = document.activeElement.id === 'label-search';
  const range = selection || isNone ? null : selectedText;
  const add = (parameter = '') => {
    const current = unit(true);
    if (!spanReview || !['null', 'none'].includes(current.kind)) current.kind = 'coded';
    if (selection) {
      const existing = targetIndex(current, selection);
      objectIndex = existing < 0 ? current.objects.length : existing;
      if (existing < 0) current.objects.push({...emptyObject(selection.kind), anchor: selection.anchor});
    }
    const object = current.objects[objectIndex];
    object.codes = object.codes.filter((label) => codeInfo(label.code).section !== section || Boolean(codeInfo(label.code).isNone) === Boolean(isNone));
    let entry = object.codes.find((label) => label.code === code && label.parameter === parameter);
    if (!entry) {
      entry = {code, parameter, evidence: []};
      object.codes.push(entry);
    }
    if (!isNone && object.kind === 'region') {
      const sampleReview = current.objects.find((target) => target.kind === 'span-review');
      if (sampleReview) sampleReview.codes = sampleReview.codes.filter((label) => codeInfo(label.code).section !== section);
      pruneEmptySpanReview(current);
    }
    const attached = canAttach(range, level);
    if (attached) addEvidence(entry, range);
    activeSection = section;
    labelQuery = '';
    update();
    queueMicrotask(() => {
      if (!$('label-results')) return;
      const target = searchFocused ? $('label-search') : [...$('label-results').querySelectorAll('[data-code]')].find((button) => button.dataset.code === code);
      target?.focus({preventScroll: true});
    });
    const message = range && hasSpanLevel(level) && !attached ? 'Label added. Select evidence within its annotation boundary.' : `${labelName(entry)} recorded${attached ? ' with selected evidence' : ''}.`;
    $('reading-status').textContent = message;
  };
  if (isNone && sample.kind === 'coded' && item.codes.some(concreteInCategory)) {
    return dialog(`Mark None for ${family}?`, '<p>This replaces the labels already applied to this target in this category.</p>', 'Mark None', () => add());
  }
  const parameterKind = code.match(/\[(Region|Country)\]/)?.[1];
  if (!parameterKind) return add();
  const field = parameterKind === 'Region' ? 'Region or cultural group' : 'Country';
  dialog(`Specify ${code}`, `<label class="field">${field}<input name="parameter" required maxlength="100"></label>`, 'Add code', (data) => {
    const value = data.get('parameter').trim();
    if (!value) return false;
    add(value);
  });
}

function selectPassage(id) {
  passageId = id;
  const draft = reading();
  const first = unitsFor(passage()).findIndex(({paragraph}, index) => isPassWorkflow() ? !passSaved(passage(), index, cycleId()) : !sampleFinished(draft, index, paragraph, savedWorkflowDirection()));
  goToUnit(Math.max(first, 0), false);
}

function goToUnit(index, focus = true, retainedSelection = null) {
  unitIndex = Math.max(0, Math.min(index, unitsFor(passage()).length - 1));
  objectIndex = 0;
  selectedText = canAttach(retainedSelection, 'Sentence + span') ? retainedSelection : null;
  labelQuery = '';
  annotationToolsOpen = false;
  if (page === 'edit') save();
  render();
  if (focus && page === 'edit') $('sample-title').focus({preventScroll: true});
}

function adjacentSample(step) {
  const index = unitIndex + step;
  if (index >= 0 && index < unitsFor(passage()).length) return {id: passageId, index};
  if ((!assignment && !cyclePreview) || practice) return null;
  const passages = editorState().passages;
  const adjacent = passages[passages.findIndex(({id}) => id === passageId) + step];
  return adjacent ? {id: adjacent.id, index: step > 0 ? 0 : unitsFor(adjacent).length - 1} : null;
}

function navigateSample(step) {
  const destination = adjacentSample(step);
  if (!destination) return false;
  passageId = destination.id;
  goToUnit(destination.index);
  return true;
}

function chooseLevel(level, section = null) {
  if (!workflowLevels.includes(level) || !supportsMode(level) || reading().committed) return;
  const selection = selectionTarget();
  const retained = selection && (labelMode(selection) === level || level === 'Sentence') ? selectedText : null;
  const modeChanged = currentLevel() !== level;
  if (section) activeSection = section;
  window.getSelection()?.removeAllRanges();
  if (modeChanged) {
    saveableProgress().activeLevel = level;
    goToUnit(unitIndex, false, retained);
  } else {
    labelQuery = '';
    renderEditor();
  }
  const controlSelector = section ? `[data-category="${section}"]` : `[data-workflow-level="${level}"]`;
  const nextControl = $('annotation').querySelector(controlSelector);
  nextControl?.focus({preventScroll: true});
}

function chooseCategory(section) {
  const category = schemaDefinition.categories.find(({id}) => id === section);
  if (!category || !cycleSections().has(section)) return;
  const current = currentLevel();
  const level = current && allowsLevel(category.level, current) ? current : category.level === 'Span' ? 'Span' : 'Sentence';
  chooseLevel(level, section);
}

function selectTarget(index) {
  objectIndex = index;
  selectedText = null;
  window.getSelection()?.removeAllRanges();
  const level = labelMode(unit().objects[index]);
  if (!reading().committed && supportsMode(level) && currentLevel() !== level) {
    saveableProgress().activeLevel = level;
    labelQuery = '';
    save();
  }
  renderEditor();
  $('annotation').querySelector(`[data-object="${index}"]`)?.focus();
}

function resetSampleProgress() {
  const progress = saveableReading().sampleWorkflow ??= {};
  progress[unitIndex] = {completed: []};
}

function hasNextReview() {
  if(screeningOnly())return Boolean(nextInPass('C1'));
  if (isPassWorkflow()) return cycleId() === 'C2' || Boolean(nextInPass('C3'));
  return (cycleId() && cycleId() !== 'C3') || Boolean(adjacentSample(1));
}

function markIrrelevant() {
  if (cycleId() || practice || reading().committed) return;
  const current = unit();
  if (current.kind === 'null') {
    unit(true).kind = '';
    resetSampleProgress();
    return goToUnit(unitIndex);
  }
  const apply = () => {
    const entry = unit(true);
    entry.objects = [emptyObject(), ...entry.objects.filter(target => target.kind === 'paragraph')];
    entry.kind = 'null';
    objectIndex = 0;
    selectedText = null;
    window.getSelection()?.removeAllRanges();
    resetSampleProgress();
    saveableProgress().activeLevel = flowOrder().find(supportsMode);
    saveSample();
    $('reading-status').textContent = sampleCompletionMessage('Marked irrelevant. Select Irrelevant again to clear the decision.');
  };
  if (labeledTargets(current).length) {
    return dialog('Mark this sample irrelevant?', '<p>This replaces the sentence and span labels. Notes are kept.</p>', 'Mark irrelevant', apply);
  }
  apply();
}

function saveSample(advance = false) {
  if (reading().committed) return advance && navigateSample(1);
  if (cycleId()) return finishCycle(advance);
  if (practice) {
    savePractice();
    if (advance) finishPractice(true);
    return;
  }
  const stage = currentLevel();
  if (!stage) {
    if (advance && completedSampleProgress(sampleProgress())) return navigateSample(1);
    $('reading-status').textContent = 'Choose a category, mark the sample Irrelevant, or use Skip before moving on.';
    return;
  }
  const current = unit();
  const targets = labeledTargets(current);
  const incomplete = current.kind === 'coded' && targets.some((item) => !item.codes.length);
  if (incomplete) {
    $('reading-status').textContent = 'Add a label to each target or remove the empty target before saving.';
    return;
  }
  const reviewed = current.kind === 'skipped' ? [] : workflowLevels.filter((level) => supportsMode(level) && (level === stage || sampleProgress().completed.includes(level) ||
    (level === 'Sentence' && ['null', 'none'].includes(current.kind)) ||
    targets.some((target) => labelMode(target) === level && target.codes.length && (current.kind === 'coded' || target.kind === 'span-review'))));
  if (!reviewed.length && current.kind !== 'skipped') {
    $('reading-status').textContent = 'Choose a level with assigned categories before saving this sample.';
    return;
  }
  const progress = saveableProgress();
  progress.completed = reviewed;
  progress.saved = true;
  progress.activeLevel = stage;
  if (advance && navigateSample(1)) {
    $('reading-status').textContent = sampleCompletionMessage('Sample saved.');
    return;
  }
  save();
  renderEditor();
  $('save-sample').focus({preventScroll: true});
  $('reading-status').textContent = sampleCompletionMessage('Sample saved.');
}

function skipSample() {
  if (cycleId()) return;
  if (practice || reading().committed || !canSkipSample(unit())) return;
  unit(true).kind = 'skipped';
  const progress = saveableProgress();
  progress.completed = [];
  progress.saved = true;
  delete progress.activeLevel;
  if (!navigateSample(1)) goToUnit(unitIndex);
  $('reading-status').textContent = sampleCompletionMessage('Sample skipped.');
}

function sampleCompletionMessage(message) {
  if (cyclePreview && totalReady() === totalUnits()) return 'Preview complete. Open Preview data to check your responses.';
  if (assignment && totalReady() === totalUnits()) {
    return hosted ? 'Assignment finished. Your coordinator can download the responses after autosave.' : 'Assignment finished. Download the full JSON and send it to your coordinator.';
  }
  if (!assignment && readyIn(passage()) === unitsFor(passage()).length) return `${message} All samples in this passage are complete.`;
  return message;
}

function exportData(scope, returned = null) {
  const copy = returned?.assignment || assignment;
  const definition = copy ? parseSchema(copy.schema) || defaultSchema : schemaDefinition;
  const model = copy ? buildSchemaModel(definition) : schemaModel;
  const readings = returned ? returned.readings || {} : state.readings;
  const collection = returned?.assignment.passages || state.passages;
  const savedDirection = returned ? returned.assignment.workflowDirection || returned.workflowDirection || 'paragraph-first' : savedWorkflowDirection();
  const direction = normalizeWorkflowDirection(savedDirection);
  const cyclePlan = ['screening','cycles','passes'].includes(direction) ? copy.schema.cyclePlan : null;
  const selected = scope === 'passage' ? [passage()] : collection;
  const passages = selected.map((item) => {
    const sourceUnits = unitsFor(item);
    const readers = readings[item.id] || {};
    function exportEntry(entry) {
      return {
        decision: entry.kind || null,
        ...(entry.screening?{screening:entry.screening}:{}),
        issues: entry.issues,
        notes: entry.notes || '',
        ...(entry.inference ? {inference:entry.inference} : {}),
        objects: entry.objects.flatMap((object, index) => (entry.kind === 'coded' || object.kind === 'span-review') && hasTargetContent(object, index) ? [{
          scope: targetScope(object, index), name: object.name, anchor: object.anchor,
          codes: ordered(object.codes, model).map((label) => {
            const {family, section, level, isNone} = model.info(label.code) || codeInfo(label.code);
            return {...label, value: codeValue(label), category: family, section, decision: isNone ? 'none' : 'label', containers: model.ancestors(label.code), level: object.kind === 'paragraph' ? 'Paragraph' : level};
          }),
        }] : []),
      };
    }
    const annotations = Object.fromEntries(Object.entries(readers).filter(([who]) => !copy || who === reader).map(([who, draft]) => [who, {
      committed: draft.committed,
      workflow: draft.workflow || {},
      sampleWorkflow: Object.fromEntries(sourceUnits.flatMap(({paragraph}, index) => {
        const progress = progressForSample(draft, index, paragraph, savedDirection);
        return draft.sampleWorkflow?.[index] || progress.completed.length || progress.activeLevel ? [[index, progress]] : [];
      })),
      sentences: sourceUnits.flatMap((bounds, index) => {
        const entry = draft.units?.[index];
        if (cyclePlan) {
          return workflowOrders[direction].flatMap(cycle => {
            const response = entry?.[cycle];
            const progress = draft.sampleWorkflow?.[index]?.cycles?.[cycle];
            if (!response && !progress) return [];
            return [{index, ...bounds, cycle, ...exportEntry(response || emptyUnit()),
              groupSpans: response?.groupSpans || [], reviewedLevels: progress?.completed || [],
              saved: Boolean(progress?.saved), savedAt: progress?.saved ? progress.savedAt : null}];
          });
        }
        const reviewedLevels = progressForSample(draft, index, bounds.paragraph, savedDirection).completed;
        const saved = sampleFinished(draft, index, bounds.paragraph, savedDirection);
        return entry || reviewedLevels.length || saved ? [{index, ...bounds, ...exportEntry(entry || emptyUnit()), reviewedLevels, saved}] : [];
      }),
      paragraphs: Object.entries(draft.paragraphs || {}).map(([index, entry]) => ({
        index: Number(index), ...entry.objects[0].anchor, unitType: 'paragraph', ...(direction === 'passes' ? {cycle: 'C3'} : {}), ...exportEntry(entry),
      })),
    }]));
    const {sampleUnits, samplingAudit, ...source} = item;
    return {...source, units: sourceUnits, annotations};
  });
  const metadata = copy ? {copyId: copy.id, copyName: copy.name, language: copy.language || '', categories: copy.sections, assignedAnnotator: copy.assignee || '',
    progress: assignmentProgress(collection, (id) => readings[id]?.[reader], savedDirection)} : {};
  const study = copy?.schema?.evaluation;
  if (study && scope === 'collection') {
    metadata.evaluationCondition = study.condition;
    const submission = (returned || state).profile?.evaluation;
    const scores = scoreSurvey(submission?.ratings, direction, cyclePlan);
    if (scores) metadata.evaluation = {...scores, condition: study.condition, submittedAt: submission.submittedAt};
  }
  if (returned) {
    metadata.annotatorEmail = returned.assignment.email;
    metadata.annotatorName = returned.profile?.name || '';
  } else if (hosted) {
    metadata.annotatorEmail = hosted.email;
    metadata.annotatorName = state.profile?.name || '';
  }
  return {schemaVersion: definition.version, schema: definition, ...(cyclePlan ? {cyclePlan} : {}), formatVersion: 1, workflowDirection: direction, workflowOrder: direction === 'flexible' ? null : workflowOrders[direction], ...metadata, offsetConvention: 'UTF-16, zero-based, end-exclusive', passages};
}

const filenamePart = (value) => value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'annotation';

function createAnnotatorCopy(source=passage(),screening=Boolean(source?.samplingAudit?.screening)) {
  const passages = state.passages.map((item) => `<label class="check-field"><input name="passage" type="checkbox" value="${h(item.id)}" ${item.id === source?.id ? 'checked' : ''}>${h(item.title)} <span class="hint">(${unitsFor(item).length})</span></label>`).join('');
  const categories = schema.map(([section, title]) => `<label class="check-field"><input name="section" type="checkbox" value="${section}" checked>${h(title)}</label>`).join('');
  dialog(hosted ? 'Create assignment link' : 'Create annotator copy', `<p>${cloud ? 'The email identifies the assignment for future migration. Anyone with the link and its generated password can open it. Share them separately.' : hosted ? 'The annotator signs in with the email you enter here.' : 'Choose <strong>Create assignment link</strong> to send a browser link and track progress in the hosted workspace. For offline work, choose <strong>Download HTML copy</strong> and make one copy per annotator.'}</p>
    <label class="field">${hosted ? 'Assignment' : 'Copy'} name<input name="name" maxlength="120" placeholder="e.g. Pilot batch 1"></label>
    ${hosted ? '<label class="field">Annotator email<input name="email" type="email" required maxlength="254" autocomplete="off"></label>' : '<label class="field">Annotator name or ID<input name="assignee" maxlength="120" placeholder="e.g. Annotator 3"></label>'}
    <label class="field">Assignment language<select name="language" required>
      <option value="" selected disabled>Choose a language</option>
      ${Object.entries(assignmentLanguages).map(([code, label]) => `<option value="${code}">${code} · ${label}</option>`).join('')}
    </select></label>
    <label class="field">Annotation workflow<select name="workflow" required>${['passes', 'screening', 'flexible', 'sentence-first', 'span-first'].map((direction) => `<option value="${direction}">${workflowOrderLabel(direction)}</option>`).join('')}</select></label>
    <fieldset class="copy-options"><legend>Evaluation mode</legend>
      <label class="check-field"><input type="checkbox" name="evaluate">Offer an optional post-task survey in English</label>
      <p class="hint">SUS, Raw NASA-TLX and HistoBias satisfaction. Ratings are linked to the assignment.</p>
      <label class="field">Study condition (optional)<input name="condition" maxlength="80" placeholder="e.g. Block B"></label>
    </fieldset>
    <fieldset class="copy-options"><legend>Passages</legend>${passages}</fieldset>
    <fieldset class="copy-options copy-categories"><legend>Categories to annotate</legend>${categories}</fieldset>
    <p class="hint" id="copy-status" role="status">The ${hosted ? 'assignment' : 'copy'} includes the selected source text and categories.</p>`, hosted ? 'Create link' : 'Download HTML copy', (options) => {
    const selected = new Set(options.getAll('passage'));
    const sections = options.get('workflow')==='screening'?schema.map(([id])=>id):options.getAll('section');
    const language = options.get('language');
    if (!Object.hasOwn(assignmentLanguages, language)) {
      $('copy-status').textContent = 'Choose an assignment language.';
      return false;
    }
    const workflowDirection = options.get('workflow');
    if (!selected.size || !sections.length || !Object.hasOwn(workflowOrders, workflowDirection)) {
      $('copy-status').textContent = 'Choose a workflow, at least one passage, and at least one category.';
      return false;
    }
    const name = options.get('name').trim() || 'Bias annotation';
    const payload = {
      id: crypto.randomUUID(), name, language, sections, workflowDirection, schema: schemaDefinition,
      passages: state.passages.filter(({id}) => selected.has(id)).map((item) => ({
        id: item.id, title: item.title, source: item.source, text: item.text, segmentation: item.segmentation, sampleUnits: unitsFor(item),
      })),
    };
    if(workflowDirection==='screening'){
      const plan=cyclePlanFrom(options,sections);
      if(!plan.criteria){$('copy-status').textContent='Enter relevance criteria.';return false;}
      if(state.passages.some(item=>selected.has(item.id)&&item.samplingAudit?.config&&item.samplingAudit.config!==language)){
        $('copy-status').textContent='Choose the language of the selected pool.';return false;
      }
      payload.schema={...schemaDefinition,cyclePlan:plan};
    }
    if (workflowDirection === 'passes') {
      const plan = cyclePlanFrom(options, sections);
      if (!validCyclePlan(plan, sections)) {
        $('copy-status').textContent = 'Assign at least one selected category to both C2 and C3. Explain changes for iterations after the first.';
        $('copy-status').scrollIntoView({block: 'nearest'});
        return false;
      }
      payload.schema = {...schemaDefinition, cyclePlan: plan};
    }
    if (options.has('evaluate')) payload.schema = {...payload.schema, evaluation: {condition: options.get('condition').trim()}};
    if (hosted) {
      const email=options.get('email').trim();
      const extra=(options.get('extraRaters')||'').split(/[\s,;]+/).filter(Boolean);
      if(workflowDirection==='screening'&&extra.length){
        const emails=[email,...extra];
        const check=document.createElement('input');
        check.type='email';
        if(emails.some(e=>{check.value=e;return e.length>254||!check.validity.valid;})||
            new Set(emails.map(e=>e.toLowerCase())).size!==emails.length){
          $('copy-status').textContent='Enter a different valid email address for each annotator.';
          return false;
        }
        void createScreeningLinks(payload,emails);
      }else void createHostedAssignment({...payload,email});
      return false;
    }
    payload.assignee = options.get('assignee').trim();
    const records = state.offlineAssignments ??= [];
    records.unshift({id: payload.id, name, language, assignee: payload.assignee, workflowDirection, iteration: payload.schema.cyclePlan?.iteration, status: 'awaiting',
      passages: payload.passages.map(({id, sampleUnits}) => ({id, count: sampleUnits.length})), received: false});
    save();
    renderSetup();
    const encoded = JSON.stringify(payload).replaceAll('<', '\\u003c');
    const marker = /(<script id="assignment-payload" type="application\/json">)null(?=<)/;
    const html = offlineTemplate.replace(marker, (_, start) => start + encoded);
    downloadFile(new Blob([html], {type: 'text/html;charset=utf-8'}), `histobias-${language}-${filenamePart(name)}-${payload.id.slice(0, 8)}.html`);
  });
  if (source?.samplingAudit) $('modal').querySelector('[name=language]').value=source.samplingAudit.config;
  setupCycleOptions(screening);
  if (!hosted) addHostedLinkOption();
}

function addHostedLinkOption() {
  const footer = $('modal').querySelector('.panel-foot');
  footer.classList.add('assignment-copy-actions');
  if (configuredHostedOrigin) {
    const url = new URL('/admin?create=assignment', configuredHostedOrigin).href;
    footer.insertAdjacentHTML('afterbegin', `<a class="outline" id="create-tracked-link" href="${h(url)}" target="_blank" rel="noopener noreferrer">Create assignment link</a>`);
    return;
  }
  footer.insertAdjacentHTML('afterbegin', '<button class="outline" type="button" id="create-tracked-link" aria-describedby="copy-status">Create assignment link</button>');
  $('create-tracked-link').onclick = () => {
    $('copy-status').textContent = 'Open the RRZE-hosted workspace to create a tracked assignment link.';
  };
}

async function requestAssignment(payload){
  const response=await hostedRequest('/api/assignments',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw Error('Could not create assignment');
  const result=await response.json();
  const {id,status,finished,total}=result;
  if(!id)throw Error('Missing assignment ID');
  hosted.assignments=[{id,email:payload.email,name:payload.name,language:payload.language,workflowDirection:payload.workflowDirection,iteration:payload.schema.cyclePlan?.iteration,status,finished,total},...(hosted.assignments||[])];
  if(page==='setup'){
    $('assignment-list').innerHTML=assignmentRows(hosted.assignments);
    setupAgreement(hosted.assignments);
  }
  return result;
}

async function createScreeningLinks(payload,emails){
  const modal=$('modal'),form=modal.querySelector('form'),status=$('copy-status');
  const results=[],failed=[];
  const lock=e=>e.preventDefault();
  modal.addEventListener('cancel',lock);
  for(const el of form.elements)el.disabled=true;
  try{
    for(const email of emails){
      status.textContent='Creating link '+(results.length+failed.length+1)+' of '+emails.length+'…';
      try{
        const {id,password}=await requestAssignment({...payload,id:crypto.randomUUID(),email});
        results.push({email,id,password});
      }catch{failed.push(email);}
    }
  }finally{modal.removeEventListener('cancel',lock);}
  if(!form.isConnected||!modal.open)return;
  dialog('C1 assignment links',`<p>${results.length} of ${emails.length} links created. No emails sent.${cloud?' Copy each password before closing and share it separately. You can reset it later under Show link.':''}</p>
    ${failed.length?`<p role="alert">Could not confirm ${h(failed.join(', '))}. Refresh progress and check Assignments before retrying those addresses.</p>`:''}
    ${results.map(({email,id,password})=>`<fieldset class="copy-options"><legend>${h(email)}</legend>
      <label class="field">Personal link<input readonly value="${h(cloud?cloud.link(id):location.origin+'/a/'+id)}"></label>
      ${password?`<label class="field">Password<input readonly value="${h(password)}"></label>`:''}
    </fieldset>`).join('')}`,'Done',()=>{modal.replaceChildren();});
  for(const field of modal.querySelectorAll('input[readonly]'))field.onclick=()=>field.select();
  const secrets=modal.querySelector('form');
  modal.addEventListener('close',()=>{if(!modal.open)secrets.remove();},{once:true});
}

async function createHostedAssignment(payload) {
  const button = $('modal').querySelector('[type=submit]');
  button.disabled = true;
  $('copy-status').textContent = 'Creating link…';
  try {
    const {id,password}=await requestAssignment(payload);
    if ($('modal').open && $('copy-status')) {
      $('modal').close();
      showAssignmentLink(id, password);
    }
  } catch {
    if ($('modal').open && $('copy-status')) $('copy-status').textContent = 'The link could not be created. Check your connection and account, then retry.';
  } finally { button.disabled = false; }
}

function addAssignmentEmail(item, url, passwordAccess) {
  const signIn = passwordAccess
    ? 'Enter the assignment password I’ll share separately. Please keep the link and password private.'
    : 'Sign in with ' + item.email + ' to access your assignment.';
  const instructions = item.workflowDirection === 'screening'?'Complete the five C1 screening questions for each sample.\n\n':item.workflowDirection === 'passes'
    ? 'Complete C2 for all samples first. C3 opens once you’ve saved every C2 response.\n\n' : '';
  const message = `Hello,

Please complete “${assignmentTitle(item.name, item.language)}” in HistoBias using your personal link below.

${url}

${signIn}

${instructions}Use “Save and Next” to move through the samples. You can reopen this link to resume your work. Your responses are saved online, so there’s no file to send back.

Thank you,
${state.profile?.name?.trim() || 'The HistoBias team'}`;
  $('modal').querySelector('.modal-body').insertAdjacentHTML('beforeend', `<section class="invite">
    <div class="invite-row"><h3>Email invitation</h3><span class="badge">Draft</span></div>
    <div class="invite-row"><label class="field">To<input readonly id="invite-to" value="${h(item.email)}"></label><button type="button" class="outline small" data-invite-copy="to">Copy address</button></div>
    <div class="invite-row"><label class="field">Subject<input id="invite-subject" value="HistoBias · ${h(assignmentTitle(item.name, item.language))}"></label><button type="button" class="outline small" data-invite-copy="subject">Copy subject</button></div>
    <label class="field">Message<textarea id="invite-body" rows="10"></textarea></label>
    <div class="object-tabs"><button type="button" class="primary" data-invite-copy="body">Copy message</button>
    <a class="outline" id="invite-compose">Open email app</a></div>
    <span role="status" class="hint" id="invite-status"></span></section>`);
  const body = $('invite-body');
  const subject = $('invite-subject');
  const status = $('invite-status');
  body.value = message;
  const updateLink = () => {
    const recipient = encodeURIComponent(item.email).replace('%40', '@');
    $('invite-compose').href = 'mailto:' + recipient + '?subject=' + encodeURIComponent(subject.value) +
      '&body=' + encodeURIComponent(body.value.replaceAll('\n', '\r\n'));
    status.textContent = '';
  };
  subject.oninput = body.oninput = updateLink;
  updateLink();
  for (const button of $('modal').querySelectorAll('[data-invite-copy]')) {
    button.onclick = async () => {
      const field = button.dataset.inviteCopy;
      const input = $('invite-' + field);
      try {
        await navigator.clipboard.writeText(input.value);
        status.textContent = {to:'Address copied', subject:'Subject copied', body:'Message copied'}[field];
      } catch {
        input.select();
        status.textContent = 'Press Ctrl+C or Cmd+C to copy the selection.';
      }
    };
  }
}

function showAssignmentLink(id, password) {
  const item = hosted.assignments.find((entry) => entry.id === id);
  if (!item) return;
  if (cloud) return showCloudLink(item, password);
  const url = new URL(`/a/${item.id}`, location.origin).href;
  dialog('Assignment link', `<p>Send this link to ${h(item.email)}. They can open it in a browser and sign in with that email. Their saved progress appears in Assignments.</p>${item.workflowDirection ? `<p class="hint">${h(workflowOrderLabel(item.workflowDirection))}</p>` : ''}<label class="field">Link<input id="assignment-link" value="${h(url)}" readonly></label><div class="object-tabs"><button type="button" class="outline small" id="copy-assignment-link">Copy link</button><span class="hint" id="link-status" role="status"></span></div>`, 'Done', () => {});
  addAssignmentEmail(item, url, false);
  $('copy-assignment-link').onclick = async () => {
    try { await navigator.clipboard.writeText(url); $('link-status').textContent = 'Copied'; }
    catch { $('assignment-link').select(); $('link-status').textContent = 'Press Ctrl+C or Cmd+C to copy.'; }
  };
}

function editProfile() {
  dialog('Your profile', `<label class="field">Signed-in email<input value="${h(hosted.email)}" readonly></label><label class="field">Name <span class="hint">Optional</span><input name="name" value="${h(state.profile?.name)}" maxlength="100" autocomplete="name"></label><p class="hint">Your name and signed-in email are included with hosted response downloads.</p>${cloud ? (!assignment ? '<button type="button" class="outline" id="rrze-backup">Download RRZE migration backup</button>' : '') + '<button type="button" class="outline" id="cloud-signout">Sign out</button><span id="cloud-status" role="status"></span>' : '<a href="/cdn-cgi/access/logout">Sign out</a>'}`, 'Save profile', (data) => {
    state.profile = {...state.profile, name: data.get('name').trim()};
    save();
  });
  if (cloud) cloudProfile();
}

function assignmentStatus(message) {
  const status = $('assignment-status');
  if (!status || page !== 'setup') return;
  status.hidden = !message;
  status.textContent = message;
}

async function refreshAssignments() {
  if (refreshingAssignments) return;
  refreshingAssignments = true;
  $('refresh-assignments').disabled = true;
  assignmentStatus('Refreshing progress…');
  try {
    const response = await hostedRequest('/api/assignments', {signal: AbortSignal.timeout(10000)});
    if (!response.ok) throw new Error('Refresh failed');
    const updated = await response.json();
    // Preserve links created while this request was in flight.
    const ids = new Set(updated.map(item => item.id));
    hosted.assignments = [...hosted.assignments.filter(item => !ids.has(item.id)), ...updated];
    lastProgressCheck = new Date();
    if (page === 'setup') {
      $('assignment-list').innerHTML = assignmentRows(hosted.assignments);
      $('progress-checked').textContent = 'Last checked ' + lastProgressCheck.toLocaleTimeString();
      assignmentStatus('Progress refreshed.');
    }
  } catch {
    assignmentStatus('Could not refresh progress. Check your connection and try again.');
  } finally {
    refreshingAssignments = false;
    if (page === 'setup') $('refresh-assignments').disabled = false;
  }
}

function offlineResponse(id, data) {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open('histobias-coordinator-responses', 1);
    opening.onerror = () => reject(opening.error);
    opening.onupgradeneeded = () => opening.result.createObjectStore('responses');
    opening.onsuccess = () => {
      const database = opening.result;
      const transaction = database.transaction('responses', data ? 'readwrite' : 'readonly');
      const store = transaction.objectStore('responses');
      const request = data ? store.put(data, id) : store.get(id);
      transaction.oncomplete = () => { database.close(); resolve(request.result); };
      transaction.onabort = () => { database.close(); reject(transaction.error); };
    };
  });
}

function summarizeOfflineResponse(data, fallbackDirection) {
  const drafts = new Map(data.passages.map(({id, annotations}) => [id, annotations.A]));
  return assignmentProgress(data.passages, (id) => drafts.get(id), data.workflowDirection || fallbackDirection);
}

async function migrateOfflineProgress(records) {
  offlineProgressMigrated = true;
  let changed = false;
  for (const record of records.filter((item) => item.received && !item.sampleProgress)) {
    try {
      const data = await offlineResponse(record.id);
      if (data && !record.sampleProgress) {
        Object.assign(record, summarizeOfflineResponse(data, record.workflowDirection), {sampleProgress: true});
        changed = true;
      }
    } catch { /* Leave an unavailable response for the coordinator to reimport. */ }
  }
  if (changed) {
    save();
    if (page === 'setup') renderSetup();
  }
}

async function importOfflineResponses(file) {
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (data.formatVersion !== 1 || typeof data.copyId !== 'string' || !/^[\da-f-]{36}$/.test(data.copyId) || !Array.isArray(data.passages) || !data.passages.length) {
      throw new Error('Choose a JSON response export from an annotator copy.');
    }
    const passages = data.passages.map((passage) => {
      if (typeof passage.id !== 'string' || typeof passage.text !== 'string' || !Array.isArray(passage.units) || !passage.units.length || passage.units.some((unit) => !Number.isInteger(unit?.paragraph)) || !passage.annotations || typeof passage.annotations !== 'object') {
        throw new Error('The response file has invalid passage data.');
      }
      return {id: passage.id, count: passage.units.length};
    });
    if (new Set(passages.map(({id}) => id)).size !== passages.length) throw new Error('The response file contains a duplicate passage.');
    const records = state.offlineAssignments ??= [];
    const previous = records.find(({id}) => id === data.copyId);
    if (previous && (previous.passages.length !== passages.length || previous.passages.some((expected) => !passages.some(({id, count}) => id === expected.id && count === expected.count)))) {
      throw new Error('Ask the annotator to download responses for the entire collection.');
    }
    if (['cycles', 'passes','screening'].includes(previous?.workflowDirection) && (data.workflowDirection !== previous.workflowDirection || previous.iteration !== data.cyclePlan?.iteration)) {
      throw new Error('The returned file does not match the assigned iteration.');
    }
    if (data.language && (typeof data.language !== 'string' || !Object.hasOwn(assignmentLanguages, data.language))) throw new Error('Unknown assignment language.');
    if (previous?.language && data.language !== previous.language) throw new Error('The returned file does not match the assigned language.');
    const summary = summarizeOfflineResponse(data, previous?.workflowDirection);
    if (previous?.status === 'finished' && summary.status !== 'finished') throw new Error('A finished response is already saved.');
    if (data.evaluation) {
      const {version, ratings, submittedAt, condition} = data.evaluation;
      const scores = scoreSurvey(ratings, data.workflowDirection, data.cyclePlan);
      if (version !== 1 || !scores || typeof condition !== 'string' || typeof submittedAt !== 'string' || !Number.isFinite(Date.parse(submittedAt))) {
        throw new Error('Invalid evaluation. Ask the annotator to export the full JSON again.');
      }
      data.evaluation = {...scores, condition, submittedAt};
    }
    // Validate the CSV representation before keeping a returned file.
    responsesCsv(data);
    await offlineResponse(data.copyId, data);
    const meta = {id: data.copyId, language: data.language, name: previous?.name || data.copyName || 'Returned assignment', assignee: previous?.assignee || data.assignedAnnotator || data.annotatorName || '',
      workflowDirection: previous?.workflowDirection || data.workflowDirection, iteration: previous?.iteration || data.cyclePlan?.iteration, passages, received: true, sampleProgress: true, ...summary};
    if (previous) Object.assign(previous, meta);
    else records.unshift(meta);
    save();
    if (page === 'setup') renderSetup();
    assignmentStatus(summary.status === 'finished' ? 'Finished responses imported.' : 'Responses imported. The assignment is still in progress.');
  } catch (error) {
    assignmentStatus(error instanceof SyntaxError ? 'The file is not valid JSON.' : error?.message || 'Could not import these responses.');
  }
}

function responseDetails(item, entry) {
  const quote = range => '“' + h(item.text.slice(range.start, range.end)) + '”';
  const parts = [];
  if (entry.decision && entry.decision !== 'coded') {
    const decisions = {...relevanceChoices, none: 'No applicable labels', null: 'Irrelevant', skipped: 'Skipped'};
    parts.push(h(Object.hasOwn(decisions, entry.decision) ? decisions[entry.decision] : entry.decision));
  }
  for (const span of entry.groupSpans || []) parts.push(quote(span));
  for (const target of entry.objects || []) {
    const anchor = target.anchor && target.scope !== 'paragraph' ? quote(target.anchor) : '';
    const name = [h(target.name), anchor].filter(Boolean).join(' · ');
    if (name) parts.push(name);
    for (const label of target.codes) {
      const evidence = (label.evidence || []).map(quote).join(', ');
      parts.push(`<span class="chip">${h(label.value || label.code)}</span> ${evidence}`);
    }
  }
  for(const [k,[label]] of Object.entries(screeningFields))if(entry.screening?.[k])parts.push(h(label)+' · '+h(entry.screening[k]));
  if (entry.notes) parts.push('<strong>Notes</strong> ' + h(entry.notes));
  for (const [key,title] of Object.entries(inferenceFields)) if (entry.inference?.[key]) parts.push('<strong>'+title+'</strong> '+h(entry.inference[key]));
  for (const issue of entry.issues || []) parts.push('<strong>' + h(issue.rule) + '</strong> ' + h(issue.note));
  return parts.map(part => '<p>' + part + '</p>').join('');
}

function annotationCheck(first,ids){
  const pools=state.passages.filter(p=>ids.has(p.id));
  const choices=(hosted?.assignments||state.offlineAssignments||[]).filter(a=>a.workflowDirection==='passes'&&
    (hosted||a.received)&&(!a.language||a.language===first.language));
  const box=$('c1-check');
  if(!choices.length){
    box.textContent='To check screening against annotations, assign this pool for C2 and C3 in Setup and collect the responses.';
    return;
  }
  box.innerHTML=`<h3>Check C1 against annotation</h3>
    <label class="field">Pool<select id="check-pool">${pools.map((p,i)=>`<option value="${i}">${h(p.title)} · ${h(p.id.slice(0,6))}</option>`).join('')}</select></label>
    <label class="field">C2 and C3 assignment<select id="check-passes">${choices.map((a,i)=>`<option value="${i}">${h([a.name,a.annotatorName||a.assignee||a.email,a.id.slice(0,6)].filter(Boolean).join(' · '))}</option>`).join('')}</select></label>
    <button type="button" class="outline small" id="check-run">Compare saved annotations</button>
    <div role="status" id="check-result"></div>`;
  const result=$('check-result'),button=$('check-run');
  box.onchange=()=>result.replaceChildren();
  button.onclick=async()=>{
    const source=pools[$('check-pool').value],choice=choices[$('check-passes').value];
    const fields=box.querySelectorAll('button,select');
    fields.forEach(el=>el.disabled=true);
    result.textContent='Loading saved annotations…';
    try{
      const second=await readAdminResponses(choice.id);
      if(!box.isConnected)return;
      const scores=compareScreening(source,first,second).map(r=>({pool:source.id,c1:first.copyId,passes:second.copyId,...r}));
      result.innerHTML=`<p class="hint">Only sentences saved in all three cycles count. C2 evidence means a group span or a group label. Missed means C1 marked the sentence irrelevant despite C2 evidence. A group mention alone does not imply bias.</p>
        <div class="preview-table"><table><thead><tr><th>Method</th><th>Paired</th><th>C1 relevant</th><th>C2 evidence</th><th>Missed</th><th>C3 labels</th><th>Othering</th><th>C2 yield</th></tr></thead>
        <tbody>${scores.map(r=>`<tr><td>${h(source.samplingAudit.screening.names[r.method]||'Controls')}</td><td>${r.paired} / ${r.total}</td><td>${r.relevant}</td><td>${r.c2Groups}</td><td>${r.missedGroups}</td><td>${r.c3Labels}</td><td>${r.othering??'N/A'}</td><td>${r.groupYield==null?'Pending':(100*r.groupYield).toFixed(1)+'%'}</td></tr>`).join('')}</tbody></table></div>
        <button type="button" class="outline small" id="check-csv">Download paired scores</button>`;
      $('check-csv').onclick=()=>downloadFile(new Blob([encodeCsv(Object.keys(scores[0]),scores.map(r=>Object.values(r)))],{type:'text/csv;charset=utf-8'}),'c1-annotations.csv');
    }catch(e){result.textContent=e.message;}
    finally{fields.forEach(el=>el.disabled=false);}
  };
}

function previewResponses(data) {
  const columns = data.cyclePlan ? workflowOrders[data.workflowDirection] : [null];
  const summary = data.progress || summarizeOfflineResponse(data);
  const rows = [];
  for (const item of data.passages) {
    const draft = item.annotations.A;
    const entries = new Map((draft?.sentences || []).map(entry => [entry.index + '/' + (entry.cycle || ''), entry]));
    const paragraphs = new Map((draft?.paragraphs || []).map(entry => [entry.index, entry]));
    item.units.forEach((unit, index) => {
      const paragraph = paragraphs.get(unit.paragraph);
      let started = Boolean(paragraph);
      const cells = columns.map(cycle => {
        const entry = entries.get(index + '/' + (cycle || ''));
        const shared = paragraph && (paragraph.cycle || null) === cycle;
        const saved = entry && (entry.saved ?? sampleFinished(draft, index, unit.paragraph, data.workflowDirection));
        started ||= Boolean(entry);
        return `<td><small class="${saved ? 'reviewed' : ''}">${saved ? '✓ Saved' : entry ? 'Draft' : 'Not started'}</small>
          ${entry ? responseDetails(item, entry) : ''}
          ${shared ? '<div class="shared-review"><strong>Paragraph ' + (unit.paragraph + 1) + '</strong>' + responseDetails(item, paragraph) + '</div>' : ''}</td>`;
      }).join('');
      rows.push({started, html:`<tr><th scope="row"><small>${h(item.title)} · Sample ${index + 1}</small>
        <p dir="auto">${h(item.text.slice(unit.start, unit.end))}</p></th>${cells}</tr>`});
    });
  }
  const started = rows.filter(row => row.started);
  const labels = columns.map(id => '<th>' + (id ? id + ' · ' + cycleTitles[id] : 'Annotations') + '</th>').join('');
  const evaluations=data.workflowDirection==='screening'?data.passages.flatMap(item=>{
    const source=state.passages.find(p=>p.id===item.id);
    const key=source?.samplingAudit?.screening;
    if(!key||source.text!==item.text||key.ids.length!==item.units.length||
      item.units.some((unit,i)=>unit.metadata?.candidate_id!==key.ids[i]))return [];
    return screeningScores(key,item.annotations.A?.sentences||[]).map(row=>({passage:item.id,...row}));
  }):[];
  const scores=evaluations.length?`<h3>C1 · Sampling evaluation</h3><p class="hint">Each saved judgment counts once per method that retrieved the sentence. Yield is relevant divided by all candidates and appears after complete screening. Uncertain judgments stay in the denominator.</p>
    <div class="preview-table"><table><thead><tr><th>Pool</th><th>Method</th><th>Saved</th><th>Relevant</th><th>Uncertain</th><th>Implicit bias</th><th>Insinuation</th><th>Yield</th></tr></thead><tbody>${evaluations.map(r=>`<tr><td>${h(state.passages.find(p=>p.id===r.passage).title)}</td><td>${h(state.passages.find(p=>p.id===r.passage).samplingAudit.screening.names[r.method]||'Controls')}</td><td>${r.saved} / ${r.total}</td><td>${r.relevant}</td><td>${r.uncertain}</td><td>${r.implicit}</td><td>${r.insinuation}</td><td>${r.yield==null?'Pending':(100*r.yield).toFixed(1)+'%'}</td></tr>`).join('')}</tbody></table></div>
    <button type="button" id="screening-csv" class="outline small">Download method scores</button><section id="c1-check" class="setup-actions"></section>`:'';
  dialog('Annotation preview', `<div><strong>${h(assignmentTitle(data.copyName, data.language))}</strong> · ${h(data.annotatorName || data.annotatorEmail || data.assignedAnnotator)}
    <p class="hint">Read only · ${summary.finished} of ${summary.total} samples complete. Drafts may change.</p></div>
    ${scores}${data.evaluation ? `<div>Evaluation · ${h(data.evaluation.condition)} · SUS ${h(data.evaluation.sus)} / 100 · Raw NASA-TLX ${Number(data.evaluation.rawTlx).toFixed(1)} / 100 · Overall satisfaction ${h(data.evaluation.ratings?.q11)}
      <button type="button" class="outline small" id="survey-csv">Evaluation CSV</button></div>` : ''}
    <div class="object-tabs"><label class="check-field"><input type="checkbox" id="include-unstarted" ${!started.length ? 'checked' : ''}>Show untouched samples</label>
      <button type="button" class="outline small" id="preview-csv">Download CSV</button>
      <button type="button" class="outline small" id="preview-json">Download JSON</button></div>
    <div class="preview-table"><table><thead><tr><th>Source text</th>${labels}</tr></thead><tbody id="response-rows"></tbody></table></div>`, 'Close', () => {});
  if(evaluations.length)$('screening-csv').onclick=()=>downloadFile(new Blob([encodeCsv(Object.keys(evaluations[0]),evaluations.map(r=>Object.values(r)))],{type:'text/csv;charset=utf-8'}),'c1-'+filenamePart(data.copyId)+'.csv');
  if(evaluations.length)annotationCheck(data,new Set(evaluations.map(r=>r.passage)));
  const toggle = $('include-unstarted');
  if (data.evaluation) $('survey-csv').onclick = () => downloadEvaluation(data);
  toggle.disabled = !started.length;
  toggle.onchange = () => {
    $('response-rows').innerHTML = (toggle.checked ? rows : started).map(row => row.html).join('');
  };
  toggle.onchange();
  for (const type of ['csv','json']) $('preview-' + type).onclick = () => downloadResponseFile(data, type, 'collection');
}

async function readAdminResponses(id) {
  let data;
  if (hosted) {
    const response = await hostedRequest(`/api/assignments/${id}/responses`, {signal: AbortSignal.timeout(10000)});
    if (!response.ok) throw new Error('Could not load this assignment.');
    data = exportData('collection', await response.json());
  } else data = await offlineResponse(id);
  if (!data) throw new Error('Import the annotator’s returned JSON first.');
  data.progress ??= summarizeOfflineResponse(data);
  return data;
}

async function downloadAdminResponses(id, format, button) {
  button.disabled = true;
  try {
    const data = await readAdminResponses(id);
    if (!data.passages.some(item => Object.values(item.annotations).some(draft => draft.sentences.length || draft.paragraphs?.length))) {
      return assignmentStatus('No annotations have been saved yet for this assignment.');
    }
    if (format === 'preview') return previewResponses(data);
    downloadResponseFile(data, format, 'collection');
    assignmentStatus(`${format.toUpperCase()} responses downloaded.`);
  } catch (error) {
    assignmentStatus(error?.message || 'Could not download these responses.');
  } finally { button.disabled = false; }
}

function responsesCsv(data) {
  const headers = [
    'Passage ID', 'Passage title', 'Source', 'Reader', 'Reading status', 'Sentence number', 'Sentence text',
    'Sentence start', 'Sentence end', 'Decision', 'Object number', 'Speech object', 'Anchor text', 'Anchor start',
    'Anchor end', 'Code', 'Code level', 'Containers', 'Evidence text', 'Evidence offsets', 'Guideline questions', 'Unit type', 'Copy name', 'Copy ID', 'Assignment language', 'Label target', 'Annotator name', 'Annotator email', 'Category', 'Category section', 'Category decision', 'Notes', 'Assigned annotator', 'Reviewed levels',
  ];
  if (data.cyclePlan) headers.push('Iteration', 'Guideline changes', 'Schema version', 'Cycle', 'Cycle saved', 'Saved at', 'Group spans', 'Group span offsets');
  if (data.workflowDirection === 'passes') headers.push('Show C2 context in C3');
  if(data.workflowDirection==='screening')headers.push('Relevance criteria',...Object.values(screeningFields).map(([name])=>name));
  if (data.workflowDirection === 'cycles') headers.push('Relevance criteria');
  const fields = Object.keys(wp3Fields).filter(key => data.passages.some(item => item.units?.some(unit => unit.metadata?.[key])));
  headers.push(...fields.map(key => wp3Fields[key]));
  const includeInference = data.passages.some(item=>Object.values(item.annotations).some(draft=>draft.sentences.some(s=>s.inference)));
  if (includeInference) headers.push(...Object.values(inferenceFields));
  if (data.progress) headers.push('Assignment status', 'Response status');
  const rows = data.passages.flatMap((item) => Object.entries(item.annotations).flatMap(([who, draft]) =>
    [...(draft.paragraphs || []), ...draft.sentences].flatMap((sentence) => {
      const base = [item.id, item.title, item.source, who, draft.committed ? 'Submitted' : 'Draft', sentence.index + 1,
        item.text.slice(sentence.start, sentence.end), sentence.start, sentence.end, sentence.decision || 'Undecided'];
      const issues = sentence.issues.map(({rule, note}) => `${rule}: ${note}`).join('\n');
      const objects = sentence.objects.length ? sentence.objects : [null];
      return objects.flatMap((object, index) => {
        const anchor = object?.anchor;
        const identity = [object ? index + 1 : '', object?.name, anchor ? item.text.slice(anchor.start, anchor.end) : '', anchor?.start, anchor?.end];
        const labels = object?.codes.length ? object.codes : [null];
        return labels.map((label) => [...base, ...identity, label?.value, label?.level, label?.containers.join(' | '),
          label?.evidence.map(({start, end}) => item.text.slice(start, end)).join('\n'),
          label?.evidence.map(({start, end}) => `${start}:${end}`).join(' | '), issues, sentence.unitType || unitName(item), data.copyName, data.copyId, data.language || '', object?.scope, data.annotatorName, data.annotatorEmail, label?.category, label?.section, label?.decision, sentence.notes, data.assignedAnnotator, sentence.reviewedLevels?.join(' | '),
          ...(data.cyclePlan ? [data.cyclePlan.iteration, data.cyclePlan.changes, data.schemaVersion, sentence.cycle,
            sentence.saved, sentence.savedAt, (sentence.groupSpans || []).map(({start, end}) => item.text.slice(start, end)).join(' | '),
            (sentence.groupSpans || []).map(({start, end}) => start + ':' + end).join(' | ')] : []),
          ...(data.workflowDirection === 'passes' ? [data.cyclePlan?.showC2Context !== false] : []),
          ...(data.workflowDirection==='screening'?[data.cyclePlan.criteria,...Object.keys(screeningFields).map(k=>sentence.screening?.[k])]:[]),
          ...(data.workflowDirection === 'cycles' ? [data.cyclePlan?.criteria || ''] : []),
          ...fields.map(key => sentence.unitType === 'paragraph' ? '' : item.units[sentence.index]?.metadata?.[key]),
          ...(includeInference ? Object.keys(inferenceFields).map(key=>sentence.inference?.[key]) : []),
          ...(data.progress ? [data.progress.status, sentence.unitType === 'paragraph' ? 'Shared paragraph' :
            (sentence.saved ?? sampleFinished(draft, sentence.index, sentence.paragraph, data.workflowDirection)) ? 'Saved' : 'Draft'] : [])]);
      });
    })
  ));
  return encodeCsv(headers, rows);
}

function downloadEvaluation(data) {
  downloadFile(new Blob([evaluationCsv(data)], {type:'text/csv;charset=utf-8'}), `evaluation-${filenamePart(data.copyId)}.csv`);
}

function downloadResponses() {
  if (practice) return;
  dialog('Download responses', `${assignment?.schema?.evaluation ? state.profile?.evaluation
    ? '<p>Full collection JSON includes your evaluation. Annotation CSV excludes it.</p><button type="button" class="outline" id="survey-csv">Evaluation CSV</button>'
    : '<p>After annotation, use Evaluate to share optional feedback before returning your JSON.</p>' : ''}
    <fieldset class="download-formats"><legend>File format</legend>
    <label><input type="radio" name="format" value="csv" checked><span><strong>CSV</strong><small>For Excel or Google Sheets</small></span></label>
    <label><input type="radio" name="format" value="json"><span><strong>JSON</strong><small>Full records and source offsets</small></span></label></fieldset>
    <label class="field">Passages<select name="scope"><option value="collection">Entire collection</option><option value="passage">Current passage</option></select></label>
    <p class="hint" id="download-status" role="status">Downloads your saved decisions. You can continue annotating afterward.</p>`, 'Download', (options) => {
    const format = options.get('format');
    const scope = options.get('scope');
    const data = exportData(scope);
    if (!data.passages.some((item) => Object.values(item.annotations).some((draft) => draft.sentences.length || draft.paragraphs.length || Object.keys(draft.sampleWorkflow).length || Object.keys(draft.workflow).length))) {
      $('download-status').textContent = 'No responses match these options.';
      return false;
    }
    downloadResponseFile(data, format, scope);
  });
  if ($('survey-csv')) $('survey-csv').onclick = () => downloadEvaluation(exportData('collection'));
}

function downloadResponseFile(data, format, scope) {
  const csv = format === 'csv';
  const blob = new Blob([csv ? responsesCsv(data) : JSON.stringify(data, null, 2)], {type: csv ? 'text/csv;charset=utf-8' : 'application/json'});
  const languagePrefix = Object.hasOwn(assignmentLanguages, data.language) ? data.language + '-' : '';
  const prefix = data.copyId ? `${languagePrefix}${filenamePart(data.copyName)}-${data.copyId.slice(0, 8)}-` : '';
  downloadFile(blob, `histobias-${prefix}${data.progress && data.progress.status !== 'finished' ? 'partial-' : ''}${scope === 'passage' ? 'passage' : 'responses'}.${format}`);
}

function downloadFile(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

for (const tab of ['setup', 'edit', 'guide']) $(`${tab}-tab`).onclick = () => {
  if (assignment && tab === 'setup') return;
  if (cyclePreview && tab === 'setup') return leaveCyclePreview();
  page = tab;
  render();
};
if (assignment) {
  document.body.classList.add('private-assignment');
  if (state.passages.length === 1) $('editor-panels').classList.add('single-passage');
}
if (hosted) {
  $('profile').hidden = false;
  $('profile').onclick = editProfile;
  $('saved').textContent = `Signed in as ${hosted.email}`;
  $('retry-save').onclick = flushHostedSave;
  window.addEventListener('online', flushHostedSave);
  window.addEventListener('beforeunload', (event) => {
    if (hostedDirty || hostedWriteInFlight) { event.preventDefault(); event.returnValue = ''; }
  });
}
$('export').onclick = downloadResponses;
$('evaluate').onclick = () => openEvaluation();
$('attach').onclick = attachEvidence;
$('reading').addEventListener('pointerup', captureSelection);
$('reading').addEventListener('keyup', captureSelection);
document.addEventListener('selectionchange', () => {
  if ($('reading').contains(window.getSelection()?.anchorNode)) captureSelection();
});
document.addEventListener('dblclick', (event) => {
  const chip = event.target.closest('[data-label-target][data-label-index]');
  if (!chip || page !== 'edit' || $('modal').open) return;
  event.preventDefault();
  window.getSelection()?.removeAllRanges();
  removeLabel(Number(chip.dataset.labelTarget), Number(chip.dataset.labelIndex));
});

function parseCsv(source) {
  const text = source.replace(/^\uFEFF/, '');
  const fields = /(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r\n|[\r\n]|$)/gy;
  const rows = [];
  let row = [];
  while (fields.lastIndex < text.length) {
    const field = fields.exec(text);
    if (!field) throw new Error('The CSV has an invalid quoted field.');
    row.push(field[1] === undefined ? field[2] : field[1].replaceAll('""', '"'));
    if (field[3] !== ',' || fields.lastIndex === text.length) {
      if (field[3] === ',') row.push('');
      rows.push(row);
      row = [];
    }
  }
  return rows;
}

function csvSamples([headings, ...rows], textColumn) {
  const columns = headings.map((heading) => heading.trim().toLowerCase());
  const beforeColumn = columns.indexOf('context_before');
  const afterColumn = columns.indexOf('context_after');
  const contextWindow = beforeColumn >= 0 || afterColumn >= 0;
  const sampleUnits = [];
  const blocks = [];
  let offset = 0;
  for (const row of rows) {
    const target = row[textColumn]?.trim();
    if (!target) continue;
    const before = row[beforeColumn]?.trim();
    const after = row[afterColumn]?.trim();
    const block = [before, target, after].filter(Boolean).join(' ');
    const start = offset + (before ? before.length + 1 : 0);
    sampleUnits.push({
      start, end: start + target.length, paragraph: blocks.length, paragraphStart: offset,
      paragraphEnd: offset + block.length, contextWindow: true, ...sourceMetadata(columns, row, textColumn),
    });
    blocks.push(block);
    offset += block.length + 2;
  }
  return {text: blocks.join('\n\n'), sampleUnits, segmentation: contextWindow ? 'sentence' : 'line'};
}

document.addEventListener('click', (event) => {
  const mark = event.target.closest('[data-region-ids]');
  if (mark && window.getSelection()?.isCollapsed) {
    const indices = mark.dataset.regionIds.split(',').map(Number);
    return selectTarget(indices[(indices.indexOf(objectIndex) + 1) % indices.length]);
  }
  const button = event.target.closest('button');
  if (!button) {
    const target = event.target.closest('.target-card')?.querySelector('button[data-object]');
    if (target && (target.getAttribute('aria-pressed') !== 'true' || !event.target.closest('[data-label-target]'))) selectTarget(Number(target.dataset.object));
    return;
  }
  const data = button.dataset;
  if ('wp3Guide' in data) return showWp3Guide();
  if (!assignment && button.id==='sampling') return samplingWorkspace();
  if (!assignment && data.audit) return downloadFile(new Blob([JSON.stringify(state.passages.find(p=>p.id===data.audit).samplingAudit,null,2)],{type:'application/json'}),'sampling-audit.json');
  if (!assignment && button.id === 'edit-schema') {
    schemaEdit = structuredClone(schemaDefinition);
    importedSchemaVersion = null;
    schemaCategoryIndex = 0;
    page = 'schema';
    return render();
  }
  if (!assignment && page === 'schema') {
    if (button.id === 'cancel-schema') { schemaEdit = null; page = 'setup'; return render(); }
    if (button.id === 'wp3-pilot') return reviewWp3Pilot();
    if (button.id === 'save-schema') return saveSchemaEdit();
    if (button.id === 'import-schema-yaml') return importSchemaYaml();
    if (button.id === 'download-schema-yaml') return downloadSchemaYaml();
    if (button.id === 'add-schema-category') return addSchemaCategory();
    if ('schemaCategory' in data) { schemaCategoryIndex = Number(data.schemaCategory); return renderSchemaEditor(); }
    if (button.id === 'remove-schema-category') {
      schemaEdit.categories.splice(schemaCategoryIndex, 1);
      schemaCategoryIndex = Math.max(0, Math.min(schemaCategoryIndex, schemaEdit.categories.length - 1));
      return renderSchemaEditor();
    }
    const category = schemaEdit.categories[schemaCategoryIndex];
    if (button.id === 'add-schema-label') {
      const index = category.labels.push({code: '', name: '', description: '', parent: '', isNew: true}) - 1;
      renderSchemaEditor();
      $('schema-editor').querySelector(`[data-schema-label="${index}"]`).focus();
      return;
    }
    if ('removeSchemaLabel' in data) {
      const [removed] = category.labels.splice(Number(data.removeSchemaLabel), 1);
      for (const label of category.labels) if (label.parent === removed.code) label.parent = '';
      return renderSchemaEditor();
    }
  }
  if (!assignment && button.id === 'add-passage') return addPassage();
  if (!assignment && button.id === 'share-copy') return createAnnotatorCopy();
  if (!assignment && hosted && button.id === 'refresh-assignments') return void refreshAssignments();
  if (!assignment && !hosted && button.id === 'import-offline-responses') return $('offline-responses-file').click();
  if (!assignment && data.responseId) return void downloadAdminResponses(data.responseId, data.responseFormat, button);
  if (data.previewCycles && !assignment) return previewSourceCycles(data.previewCycles);
  if (button.id === 'leave-preview') return leaveCyclePreview();
  if (button.id === 'preview-data') return showCycleData();
  if (data.previewPassage && !assignment) {
    page = 'edit';
    return selectPassage(data.previewPassage);
  }
  if (data.showLink && hosted && !assignment) return showAssignmentLink(data.showLink);
  if (data.passage) return selectPassage(data.passage);
  if (cycleId() && handleCycleButton(button)) return;
  if (data.workflowLevel === 'Sentence') return selectTarget(0);
  if (data.workflowLevel) return chooseLevel(data.workflowLevel);
  if ('step' in data) return data.step === '1' ? saveSample(true) : navigateSample(-1);
  if (button.id === 'irrelevant-sample') return markIrrelevant();
  if (button.id === 'skip-sample') return skipSample();
  if (button.id === 'keyboard-shortcuts') return showKeyboardShortcuts();
  if (button.id === 'save-next') return saveSample(true);
  if (button.id === 'save-sample') return saveSample();
  if (button.id === 'practice-save') return savePractice();
  if (button.id === 'practice-next') return saveSample(true);
  if (button.id === 'clear-annotations') return clearAnnotations();
  if (button.id === 'clear-selection') return clearSelection();
  if ('object' in data) return selectTarget(Number(data.object));
  if ('removeTarget' in data && !reading().committed) {
    const index = Number(data.removeTarget);
    if (labelMode(unit().objects[index]) !== currentLevel()) return;
    const current = unit(true);
    const name = labelMode(current.objects[index]).toLowerCase();
    const remove = () => {
      current.objects.splice(index, 1);
      if (objectIndex === index) objectIndex = 0;
      else if (objectIndex > index) objectIndex -= 1;
      if (!labeledTargets(current).length) current.kind = '';
      update();
    };
    if (current.objects[index].codes.length) return dialog(`Remove this ${name}?`, '<p>The target and its labels will be removed.</p>', `Remove ${name}`, remove);
    return remove();
  }
  if (!$('annotation').contains(button) || reading().committed) return;
  if (data.category) return chooseCategory(data.category);
  if (!currentLevel()) return;
  if (data.code) return addCode(data.code);
  if ('removeCode' in data) return removeLabel(Number(data.codeTarget), Number(data.removeCode));
  const current = unit(true);
  const object = current.objects[objectIndex];
  if ('kind' in data) {
    current.kind = data.kind;
    if (data.kind !== 'coded') objectIndex = 0;
  }
  else if (button.id === 'add-object') { current.objects.push(emptyObject('object')); objectIndex = current.objects.length - 1; }
  else if (button.id === 'remove-object') {
    if (object.codes.length || object.anchor || object.name.trim()) return dialog('Remove this speech object?', '<p>Its label stack and spans will be removed from this draft.</p>', 'Remove object', () => {
      current.objects.splice(objectIndex, 1);
      objectIndex = Math.max(0, objectIndex - 1);
      update();
    });
    current.objects.splice(objectIndex, 1);
    objectIndex = Math.max(0, objectIndex - 1);
  } else if (button.id === 'remove-anchor') object.anchor = null;
  else if ('removeIssue' in data) current.issues.splice(Number(data.removeIssue), 1);
  else if (data.evidence) {
    const [code, span] = data.evidence.split(',').map(Number);
    object.codes[code].evidence.splice(span, 1);
  }
  update();
});

$('setup').addEventListener('change', (event) => {
  if (assignment || hosted || event.target.id !== 'offline-responses-file') return;
  const file = event.target.files[0];
  event.target.value = '';
  void importOfflineResponses(file);
});

$('schema-editor').addEventListener('input', (event) => {
  if (assignment || page !== 'schema' || !schemaEdit) return;
  const input = event.target;
  const category = schemaEdit.categories[schemaCategoryIndex];
  if (input.id === 'schema-name') schemaEdit.name = input.value;
  else if (input.id === 'schema-category-name') category.name = input.value;
  else if (input.id === 'schema-category-level') category.level = input.value;
  else if ('schemaLabel' in input.dataset) category.labels[Number(input.dataset.schemaLabel)][input.dataset.schemaField] = input.value;
});

$('annotation').addEventListener('input', (event) => {
  if (event.target.id === 'label-search') {
    labelQuery = event.target.value;
    return renderLabelResults();
  }
  if (event.target.dataset.inference) {
    if (!currentLevel() || reading().committed) return;
    const current = unit(true);
    (current.inference ??= {})[event.target.dataset.inference] = event.target.value;
    $('clear-annotations').disabled = !hasAnnotations(current);
    markCurrentUnreviewed();
    return save();
  }
  if (event.target.id === 'annotation-notes') {
    const level = currentLevel();
    if (!level || reading().committed) return;
    const current = unit(true);
    current.notes = event.target.value;
    $('clear-annotations').disabled = !hasAnnotations(current, level);
    markCurrentUnreviewed();
    return save();
  }
  if (event.target.id !== 'object-name' || reading().committed) return;
  unit(true).objects[objectIndex].name = event.target.value;
  const button = $('annotation').querySelector(`[data-object="${objectIndex}"]`);
  button.textContent = targetName(unit().objects[objectIndex], objectIndex);
  $('sample-status').textContent = complete(unit()) ? 'Labeled' : 'Needs labels';
  markCurrentUnreviewed();
  save();
});
document.addEventListener('keydown', (event) => {
  if (interfaceTour || page !== 'edit' || $('modal').open || event.defaultPrevented || event.isComposing || event.repeat || event.altKey) return;
  const search = event.target.id === 'label-search';
  const editing = event.target.closest('input, textarea, select, [contenteditable]');
  if (event.key === 'Escape' && selectedText) {
    event.preventDefault();
    return clearSelection();
  }
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    return saveSample(event.shiftKey && !practice);
  }
  if (search && !event.shiftKey && ['Enter', 'ArrowDown'].includes(event.key)) {
    if (event.key === 'Enter' && !labelQuery.trim()) return;
    const first = $('label-results').querySelector('[data-code]');
    if (!first) return;
    event.preventDefault();
    if (event.key === 'ArrowDown') return first.focus();
    return addCode(first.dataset.code);
  }
  if (editing || event.ctrlKey || event.metaKey) return;
  const key = event.key.toLowerCase();
  if (key === '?') {
    event.preventDefault();
    $('keyboard-shortcuts').focus({preventScroll: true});
    return showKeyboardShortcuts();
  }
  if (event.shiftKey) {
    if (key === 's' && !practice) {
      event.preventDefault();
      skipSample();
    }
    return;
  }
  switch (key) {
    case '/':
      event.preventDefault();
      if (!currentLevel() && !reading().committed) chooseLevel(flowOrder().find(supportsMode));
      $('label-search')?.focus();
      break;
    case '1':
      event.preventDefault();
      chooseLevel('Sentence');
      break;
    case '2':
      event.preventDefault();
      chooseLevel('Span');
      break;
    case 'p':
    case '[':
      event.preventDefault();
      navigateSample(-1);
      break;
    case 'n':
    case ']':
      event.preventDefault();
      saveSample(true);
      break;
  }
});

if (isPassWorkflow() && cycleId() === 'C3' && passCount('C2') !== totalUnits()) state.session.pass = 'C2';
render();
if (hosted && !assignment) {
  const adminUrl = new URL(location.href);
  if (adminUrl.searchParams.get('create') === 'assignment') {
    adminUrl.searchParams.delete('create');
    history.replaceState(null, '', adminUrl);
    createAnnotatorCopy();
  }
}
if (assignment && totalReady() === 0) {
  let tutorialSeen = false;
  try { tutorialSeen = localStorage.getItem(tutorialKey) === '1'; } catch { /* Show the tutorial when storage is unavailable. */ }
  if (!tutorialSeen) showTutorial();
}

if(!assignment){
  function syncSamplingPage(){
    if(isSetupData()){if(!$('modal').open){page='setup';render();samplingWorkspace();}}
    else if($('modal').open && $('sampler')) $('modal').close();
  }
  window.addEventListener('popstate',syncSamplingPage);
  syncSamplingPage();
}
