// A cycle assignment stores independent responses under the same sample index.
let cyclePreview = null;
const c1Criteria='Select Relevant when the statement gives evidence for annotating a social group or an inferred group reference in C2, or a group-related speech act in C3. Include neutral portrayals and counterexamples. A keyword alone is insufficient. Select Irrelevant when neither applies, or Uncertain when context is ambiguous. Read the highlighted sentence in its supplied context. Interpret terms in the language, place and period of the source. Distinguish reported speech from endorsement. Judge bias, insinuation, group reference and context separately, even for irrelevant items. Do not infer a specific group without contextual evidence. Mark insufficient context when needed.';
function screeningOnly(){return !practice && Boolean(cyclePreview?cyclePreview.plan.screening:assignment?.workflowDirection==='screening');}
const cycleTitles = {C1: 'Relevance', C2: 'Groups & spans', C3: 'Speech acts'};
const relevanceChoices = {relevant: 'Relevant', irrelevant: 'Irrelevant', uncertain: 'Uncertain', criteria_missing: 'Not assessed · Criteria missing'};

function currentCyclePlan() {
  return cyclePreview?.plan || assignment.schema.cyclePlan;
}

function cyclePlanFrom(options, sections) {
  if(options.get('workflow')==='screening')return {screening:true,iteration:1,changes:'',criteria:options.get('criteria').trim(),mapping:{}};
  return {iteration: Number(options.get('iteration')), showC2Context: options.has('showC2Context'), changes: options.get('changes').trim(),
    mapping: Object.fromEntries(sections.map(id => [id, options.get('map-' + id)]))};
}

function previewSourceCycles(id) {
  const item = state.passages.find(p => p.id === id);
  if(item.samplingAudit?.screening)return startCyclePreview([item],{screening:true,iteration:1,criteria:c1Criteria,changes:'',mapping:{}});
  const sections = schema.map(([section]) => section);
  const mapping = Object.fromEntries(sections.map(section => [section, section.startsWith('1.') ? 'C2' : 'C3']));
  const plan = {iteration: 1, changes: '', mapping};
  if (!validCyclePlan(plan, sections)) {
    dialog('Choose cycle categories', '<p>The default mapping needs categories for both C2 and C3. Select C2 then C3 in the assignment form and assign at least one category to each screening.</p>', 'Close', () => {});
    return;
  }
  startCyclePreview([item], plan);
}

function startCyclePreview(passages, plan, form = null) {
  const previous = {passageId, unitIndex, objectIndex, selectedText, labelQuery, activeSection,
    annotationToolsOpen, availableSections, search: $('passage-search').value, scroll: window.scrollY};
  if (form) {
    $('modal').close();
    form.remove();
  }
  cyclePreview = {state: {passages, readings: {}}, plan, form, previous};
  $('passage-search').value = '';
  $('profile').hidden = true;
  availableSections = new Set(Object.keys(plan.mapping));
  activeSection = null;
  passageId = passages[0].id;
  page = 'edit';
  goToUnit(0);
  window.scrollTo(0, 0);
}

function leaveCyclePreview() {
  const {previous, form, state: preview} = cyclePreview;
  cyclePreview = null;
  ({passageId, unitIndex, objectIndex, selectedText, labelQuery, activeSection,
    annotationToolsOpen, availableSections} = previous);
  $('passage-search').value = previous.search;
  $('profile').hidden = !hosted;
  page = 'setup';
  render();
  window.scrollTo(0, previous.scroll);
  if (form) {
    $('modal').replaceChildren(form);
    $('modal').showModal();
    $('preview-selected-cycles').focus();
  } else {
    const source = [...document.querySelectorAll('[data-preview-cycles]')].find(button => button.dataset.previewCycles === preview.passages[0].id);
    source?.focus({preventScroll: true});
  }
}

function showCycleData() {
  const {state: preview, plan} = cyclePreview;
  const rows = preview.passages.map((item, passageIndex) => {
    const draft = preview.readings[item.id]?.[reader];
    const samples = unitsFor(item).map(({start, end, paragraph}, index) => {
      const cells = (plan.screening?workflowOrders.screening:workflowOrders.passes).map(id => {
        const response = draft?.units[index]?.[id];
        const saved = draft?.sampleWorkflow?.[index]?.cycles?.[id]?.saved;
        const labels = response?.objects.flatMap(target => target.codes.map(label => {
          const quote = target.anchor ? ' · “' + item.text.slice(target.anchor.start, target.anchor.end) + '”' : '';
          return labelName(label) + quote;
        })) || [];
        if(id==='C1'&&response)labels.push(relevanceChoices[response.kind]||'',...Object.values(response.screening||{}));
        if (response?.kind === 'none') labels.push('No applicable sample labels');
        if (id === 'C3') {
          for (const {code} of draft?.paragraphs?.[paragraph]?.objects[0].codes || []) {
            labels.push('Paragraph · ' + codeInfo(code).family + ' · ' + (codeInfo(code).isNone ? 'No' : 'Yes'));
          }
        }
        for (const span of response?.groupSpans || []) labels.push('“' + item.text.slice(span.start, span.end) + '”');
        return `<td><small class="${saved ? 'reviewed' : ''}">${saved ? '✓ Saved' : response ? 'Draft' : 'Not started'}</small>
          ${labels.map(label => `<p>${h(label)}</p>`).join('')}
          ${response?.notes ? `<p class="hint">${h(response.notes)}</p>` : ''}</td>`;
      }).join('');
      return `<tr><th scope="row"><button class="quiet" type="button" data-open-sample="${index}" data-source="${passageIndex}">Sample ${index + 1}</button><p>${h(item.text.slice(start, end))}</p></th>${cells}</tr>`;
    }).join('');
    return `<tbody><tr><th class="preview-source" scope="rowgroup" colspan="3">${h(item.title)}</th></tr>${samples}</tbody>`;
  }).join('');
  dialog('Preview data', `<p>Iteration ${plan.iteration} · ${totalReady()} of ${totalUnits()} samples ready</p>
    <p class="hint">Select a sample to review it. These responses are temporary.</p>
    <div class="preview-table"><table><thead><tr><th>Source text</th>${plan.screening?'<th>C1 · Sampling evaluation</th>':'<th>C2 · Groups & spans</th><th>C3 · Speech acts</th>'}</tr></thead>${rows}</table></div>`, 'Back to preview', () => {});
  $('modal').querySelector('.preview-table').onclick = event => {
    const button = event.target.closest('[data-open-sample]');
    if (!button) return;
    $('modal').close();
    passageId = preview.passages[Number(button.dataset.source)].id;
    page = 'edit';
    goToUnit(Number(button.dataset.openSample));
    $('sample-title').scrollIntoView({block: 'center'});
  };
}

function setupCycleOptions(screening=false) {
  const form = $('modal').querySelector('form');
  const workflow = form.elements.workflow;
  workflow.parentElement.insertAdjacentHTML('afterend', `<fieldset class="copy-options" id="c1-settings" hidden disabled>
    <legend>C1 · Sampling evaluation</legend>
    ${hosted?`<label class="field">Additional annotator emails<textarea name="extraRaters" rows="3" placeholder="One email per line, or separate with commas"></textarea></label>
    <p class="hint">Each annotator gets a private copy of the same material and criteria. No invitations are sent automatically.</p>`:''}
    <p class="hint">One pass. Annotators judge relevance, bias, insinuation, group reference and context. For method scores, select a C1 pool from Sampling. Keep assignment names neutral.</p>
    <details><summary>Current codebook categories</summary><p class="hint">${schema.map(([id,title])=>h(id+' '+title)).join(' · ')}</p></details>
    <label class="field">Relevance criteria<textarea name="criteria" required maxlength="1500" rows="4">${c1Criteria}</textarea></label>
  </fieldset><fieldset id="cycle-settings" hidden disabled>
    <legend>Two passes across the assignment</legend>
    <p class="hint">Finish groups and spans for every sample in C2. Then review speech acts in C3. Relevance is screened separately.</p>
    <label class="field">Iteration number<input name="iteration" type="number" min="1" value="1" required></label>
    <label class="check-field"><input type="checkbox" name="showC2Context" checked>
      <span>Show C2 groups and spans during C3<br><span class="hint">Clear to hide C2 labels and highlights in C3 for this iteration. C2 responses are still saved.</span></span></label>
    <label class="field">Guideline changes and rationale<textarea name="changes" rows="2" maxlength="1500" placeholder="What changed since the previous round, and why?"></textarea></label>
  </fieldset>`);
  for (const box of form.querySelectorAll('[name=section]')) {
    const select = document.createElement('select');
    select.name = 'map-' + box.value;
    select.className = 'cycle-mapping';
    select.setAttribute('aria-label', 'Cycle for ' + box.parentElement.textContent);
    select.add(new Option('C2 · Groups', 'C2'));
    select.add(new Option('C3 · Speech acts', 'C3'));
    select.value = box.value.startsWith('1.') ? 'C2' : 'C3';
    box.parentElement.after(select);
    box.onchange = () => { select.disabled = !box.checked; };
  }
  const preview = document.createElement('button');
  preview.type = 'button';
  preview.id = 'preview-selected-cycles';
  preview.className = 'outline';
  preview.textContent = 'Preview cycles';
  form.querySelector('[type=submit]').before(preview);
  preview.onclick = () => {
    const options = new FormData(form);
    const sections = options.getAll('section');
    const selected = new Set(options.getAll('passage'));
    const plan = cyclePlanFrom(options, sections);
    if(plan.screening&&(!selected.size||!plan.criteria)){
      $('copy-status').textContent='Select a passage and enter relevance criteria.';return;
    }
    if (!plan.screening && (!selected.size || !validCyclePlan(plan, sections))) {
      $('copy-status').textContent = 'Select passages and categories for both C2 and C3. Enter an iteration and explain changes after the first round.';
      $('copy-status').scrollIntoView({block: 'nearest'});
      return;
    }
    startCyclePreview(state.passages.filter(item => selected.has(item.id)), plan, form);
  };
  workflow.onchange = () => {
    const enabled = workflow.value === 'passes';
    const screening=workflow.value==='screening';
    $('c1-settings').hidden=$('c1-settings').disabled=!screening;
    form.querySelector('.copy-categories').hidden=screening;
    preview.hidden = !enabled&&!screening;
    preview.textContent=screening?'Preview C1':'Preview cycles';
    $('cycle-settings').hidden = $('cycle-settings').disabled = !enabled;
    form.querySelector('.copy-categories').classList.toggle('mapping', enabled);
    for (const select of form.querySelectorAll('.cycle-mapping')) select.hidden = !enabled;
  };
  if(hosted){
    const submit=form.querySelector('[type=submit]');
    const update=()=>{
      const n=1+form.elements.extraRaters.value.split(/[\s,;]+/).filter(Boolean).length;
      submit.textContent=workflow.value==='screening'&&n>1?'Create '+n+' links':'Create link';
    };
    form.elements.extraRaters.oninput=update;
    workflow.addEventListener('change',update);
  }
  if(screening)workflow.value='screening';
  workflow.onchange();
}

function cycleRecord(create = false) {
  if (!create) return reading().sampleWorkflow?.[unitIndex];
  const samples = saveableReading().sampleWorkflow ??= {};
  return samples[unitIndex] ??= {completed: [], ...(isPassWorkflow() ? {} : {activeCycle: 'C1'}), cycles: {}};
}

function isPassWorkflow() {
  return !practice && Boolean(cyclePreview || screeningOnly() || assignment?.workflowDirection === 'passes');
}

function passSaved(item, index, id) {
  return editorState().readings[item.id]?.[reader]?.sampleWorkflow?.[index]?.cycles?.[id]?.saved === true;
}

function passReadyIn(item, id) {
  return unitsFor(item).filter((_, index) => passSaved(item, index, id)).length;
}

function passCount(id) {
  return editorState().passages.reduce((n, item) => n + passReadyIn(item, id), 0);
}

function nextInPass(id, fromStart = false) {
  const items = editorState().passages;
  const start = fromStart ? 0 : items.findIndex(item => item.id === passageId);
  for (let offset = 0; offset <= items.length; offset++) {
    const item = items[(start + offset) % items.length];
    const first = !offset && !fromStart ? unitIndex + 1 : 0;
    const end = offset === items.length ? (fromStart ? 0 : unitIndex) : unitsFor(item).length;
    for (let index = first; index < end; index++) {
      if (!passSaved(item, index, id)) return {passageId: item.id, index};
    }
  }
  return null;
}

function cycleId() {
  if(screeningOnly())return 'C1';
  if (isPassWorkflow()) return editorState().session?.pass === 'C3' ? 'C3' : 'C2';
  if (practice || (!cyclePreview && assignment?.workflowDirection !== 'cycles')) return null;
  return cycleRecord()?.activeCycle || 'C1';
}

function cycleProgress(create = false) {
  const id = cycleId();
  if (!create) return cycleRecord()?.cycles[id] || {completed: []};
  return cycleRecord(true).cycles[id] ??= {completed: []};
}

function cycleSections() {
  const id = cycleId();
  if (!id) return availableSections;
  return new Set([...availableSections].filter(section => currentCyclePlan().mapping[section] === id));
}

function invalidateCycle() {
  const record = cycleRecord(true);
  for (const id of workflowOrders.cycles.slice(workflowOrders.cycles.indexOf(cycleId()))) {
    if (record.cycles[id]) record.cycles[id].saved = false;
  }
}

function openCycle(id, advance = false) {
  if (isPassWorkflow()) {
    if (!workflowOrders.passes.includes(id) || (id === 'C3' && passCount('C2') !== totalUnits())) return;
    (editorState().session ??= {}).pass = id;
    activeSection = null;
    window.getSelection()?.removeAllRanges();
    const next = advance && nextInPass(id, true);
    if (advance) passageId = next?.passageId || editorState().passages[0].id;
    goToUnit(advance ? next?.index ?? 0 : unitIndex);
    return;
  }
  const preceding = workflowOrders.cycles.slice(0, workflowOrders.cycles.indexOf(id));
  if (!workflowOrders.cycles.includes(id) || preceding.some(key => !cycleRecord()?.cycles[key]?.saved)) return;
  cycleRecord(true).activeCycle = id;
  activeSection = null;
  window.getSelection()?.removeAllRanges();
  goToUnit(unitIndex);
}

function clearCycle() {
  const id = cycleId();
  dialog('Clear ' + id + '?', '<p>Remove this sample’s response for the current pass. Shared paragraph decisions and later responses stay available for review.</p>', 'Clear cycle', () => {
    invalidateCycle();
    delete saveableReading().units[unitIndex][id];
    delete cycleRecord(true).cycles[id];
    goToUnit(unitIndex);
  });
}

function finishCycle(advance) {
  const id = cycleId();
  const current = unit();
  const stage = currentLevel();
  const targets = labeledTargets(current);
  const error = message => {
    $('reading-status').textContent = message;
    $('cycle-error').textContent = message;
  };
  if(screeningOnly()&&!screeningComplete(current))return error('Choose relevance and one answer for each C1 question.');
  if (id === 'C1' && !Object.hasOwn(relevanceChoices, current.kind)) return error('Choose a relevance assessment first.');
  if (id !== 'C1' && current.kind !== 'none' && (!targets.length || targets.some(target => !target.codes.length))) {
    return error('Apply a label to each target or indicate that no sample labels apply.');
  }
  const progress = cycleProgress(true);
  progress.saved = true;
  progress.savedAt = new Date().toISOString();
  progress.completed = workflowLevels.filter(level => level === stage || targets.some(target => labelMode(target) === level));
  if (isPassWorkflow()) {
    const next = advance && nextInPass(id);
    if (advance && !next && id === 'C2') {
      openCycle('C3', true);
      $('reading-status').textContent = 'C2 complete. Now review speech acts in C3.';
      return;
    }
    if (next) passageId = next.passageId;
    goToUnit(next ? next.index : unitIndex);
    $('reading-status').textContent = id === 'C2' && passCount(id) === totalUnits()
      ? 'C2 complete. Select C3 to start the next pass.' : sampleCompletionMessage(id + ' saved.');
    return;
  }
  const next = workflowOrders.cycles[workflowOrders.cycles.indexOf(id) + 1];
  if (advance && next) return openCycle(next);
  if (!advance || !navigateSample(1)) goToUnit(unitIndex);
  $('reading-status').textContent = sampleCompletionMessage(id + ' saved.');
}

function paragraphQuestions() {
  if (!isPassWorkflow() || cycleId() !== 'C3' || schemaDefinition.version !== '1.5') return [];
  return ['biasOth', 're'].filter(code => order.has(code) && cycleSections().has(codeInfo(code).section));
}

function paragraphPanel() {
  const questions = paragraphQuestions();
  if (!questions.length) return '';
  const {paragraph, paragraphStart, paragraphEnd} = unitsFor(passage())[unitIndex];
  const labels = reading().paragraphs?.[paragraph]?.objects[0].codes || [];
  const rows = questions.map(code => {
    const {section, family} = codeInfo(code);
    const choices = [code, 'none:' + section].map((value, i) =>
      `<button class="outline small" data-paragraph-code="${h(value)}" aria-pressed="${labels.some(label => label.code === value)}">${i ? 'No' : 'Yes'}</button>`).join('');
    return `<div class="object-tabs" role="group" aria-label="${h(family)}"><strong>${h(family)}</strong>${choices}</div>`;
  }).join('');
  return `<section class="paragraph-review"><details><summary>Paragraph ${paragraph + 1} · Read full text</summary><p dir="auto">${h(passage().text.slice(paragraphStart, paragraphEnd))}</p></details>
    ${rows}<small class="hint">Shared across this paragraph. Select again to clear. Mark the supporting words in each sample.</small></section>`;
}

function toggleParagraphCode(code) {
  const {paragraph, paragraphStart, paragraphEnd} = unitsFor(passage())[unitIndex];
  const section = codeInfo(code).section;
  if (!paragraphQuestions().some(key => code === key || code === 'none:' + codeInfo(key).section)) return;
  const paragraphs = saveableReading().paragraphs ??= {};
  const old = paragraphs[paragraph]?.objects[0].codes || [];
  const codes = old.filter(label => codeInfo(label.code).section !== section);
  if (!old.some(label => label.code === code)) codes.push({code, parameter: '', evidence: []});
  if (!codes.length) delete paragraphs[paragraph];
  else paragraphs[paragraph] = {...emptyUnit(), kind: 'coded', objects: [
    {...emptyObject('paragraph'), anchor: {start: paragraphStart, end: paragraphEnd}, codes}
  ]};
  update();
}

function handleCycleButton(button) {
  const data = button.dataset;
  if (data.paragraphCode) toggleParagraphCode(data.paragraphCode);
  else if (data.cycle) openCycle(data.cycle);
  else if(data.screenField&&screeningOnly()){
    (unit(true).screening??={})[data.screenField]=data.screenValue;
    update();
  } else if (data.relevance) {
    unit(true).kind = data.relevance;
    update();
  } else if (button.id === 'cycle-none') {
    unit(true).kind = unit().kind === 'none' ? '' : 'none';
    update();
  } else if (button.id === 'group-span' && selectionTarget()) {
    const spans = unit(true).groupSpans ??= [];
    const {start, end} = selectedText;
    if (!spans.some(span => span.start === start && span.end === end)) spans.push({start, end});
    window.getSelection()?.removeAllRanges();
    update();
  } else if ('deleteSpan' in data) {
    unit(true).groupSpans.splice(Number(data.deleteSpan), 1);
    update();
  } else return false;
  return true;
}

function c2Context(response, text) {
  const ranges = [];
  const rows = [];
  const quote = ({start, end}) => '“' + h(text.slice(start, end)) + '”';
  const mark = ({start, end}, label) => {
    ranges.push({start, end, family: 'anchor', label: 'C2 · ' + label});
  };
  for (const target of response?.objects || []) {
    if (!target.codes.length) continue;
    const labels = target.codes.map(labelName).join(', ');
    const descriptions = [];
    if (target.name) descriptions.push(h(target.name));
    if (target.anchor) {
      mark(target.anchor, labels);
      descriptions.push(quote(target.anchor));
    }
    for (const entry of target.codes) {
      for (const span of entry.evidence || []) {
        mark(span, labelName(entry));
        descriptions.push(quote(span));
      }
    }
    rows.push(`<div><strong>${h(labels)}</strong> ${[...new Set(descriptions)].join(' · ')}</div>`);
  }
  const spans = response?.groupSpans || [];
  if (response?.inference?.group) rows.push('<div>Inferred group · '+h(response.inference.group)+'</div>');
  for (const span of spans) mark(span, 'Group span');
  if (spans.length) rows.push(`<div class="chips">${spans.map(span => `<span class="chip">${quote(span)}</span>`).join('')}</div>`);
  const html = `<section class="c2-context" aria-label="C2 groups and spans">
    <div class="reading-label">C2 · Groups and spans <span>Read only</span></div>
    ${rows.join('') || '<span class="hint">No groups or spans recorded.</span>'}</section>`;
  return {ranges, html};
}

function renderCycle(current) {
  const id = cycleId();
  const {iteration, changes, criteria} = currentCyclePlan();
  const entries = reading().units[unitIndex] || {};
  const cycles = cycleRecord()?.cycles || {};
  const complete = cycles[id]?.saved;
  const passes = isPassWorkflow();
  const total = totalUnits();
  const steps = screeningOnly()?'<strong>C1 · Sampling evaluation</strong>':passes ? workflowOrders.passes.map(key => {
    const locked = key === 'C3' && passCount('C2') < total;
    return `<button data-cycle="${key}" aria-pressed="${key === id}" ${locked ? 'disabled' : ''}><strong>${key} · ${cycleTitles[key]}</strong>${passCount(key)} / ${total}${locked ? ' · Locked' : ''}</button>`;
  }).join('') : workflowOrders.cycles.map((key, index, list) => {
    const locked = index && !cycles[list[index - 1]]?.saved;
    return `<button data-cycle="${key}" aria-pressed="${key === id}" ${locked ? 'disabled' : ''}><strong>${key} ${cycles[key]?.saved ? '✓' : ''}</strong>${cycleTitles[key]}</button>`;
  }).join('');
  const question = {
    C1: criteria ? 'Does this sample meet the relevance criteria?' : 'No relevance criteria provided',
    C2: 'Who is described? Mark group mentions and distinguish unrelated speech objects. Titles and pronouns alone do not establish exclusion.',
    C3: 'Whose view is expressed, and who is addressed? Mark othering, arguments and stance. Use topoi for recurring motifs.'
  }[id];
  const spans = (entries.C2?.groupSpans || []).map(({start, end}, index) =>
    `<span class="chip">${h(passage().text.slice(start, end))}${id === 'C2' ? `<button data-delete-span="${index}" aria-label="Remove group span">×</button>` : ''}</span>`).join('');
  const groups = entries.C2?.objects.flatMap(target => target.codes.map(labelName)) || [];
  const previous = id === 'C1' || passes ? '' : `<details class="cycle-summary"><summary>Earlier screenings · ${relevanceChoices[entries.C1?.kind]}</summary>
    ${id === 'C3' ? `<p>${h(groups.join(', ') || 'No applicable group labels')}</p><div class="chips">${spans}</div>` : ''}
    <p>Changing an earlier response requires reviewing later cycles again.</p></details>`;
  const panel = `<section id="cycle-panel">
    <div class="cycle-heading">Iteration ${iteration} · ${screeningOnly()?'Single pass':passes ? 'Pass ' + (id === 'C2' ? 1 : 2) + ' of 2' : 'Cycle ' + id.slice(1) + ' of 3'} <span>${complete ? 'Saved' : 'In progress'}</span></div>
    <div class="cycle-steps">${steps}</div>
    ${changes ? `<details><summary>Guideline changes</summary><p>${h(changes)}</p></details>` : ''}
    ${previous}<strong>${question}</strong>${paragraphPanel()}
    ${id === 'C3' ? '<button type="button" class="quiet wp3-link" data-wp3-guide>Compare sentiment, solidarity and bias</button>' : ''}
    ${id === 'C1' ? `<p class="hint" style="white-space:pre-wrap;overflow-wrap:anywhere">${criteria ? h(criteria) : 'If you haven’t received criteria separately, select “Not assessed” and continue to C2.'}</p>
      <div class="relevance">${Object.entries(relevanceChoices).filter(([key]) => key !== 'criteria_missing' || !criteria).map(([key, title]) =>
      `<button data-relevance="${key}" aria-pressed="${current.kind === key}">${title}</button>`).join('')}</div>` : ''}
    ${screeningOnly()?Object.entries(screeningFields).map(([key,[title,values]])=>`<div class="c1-question"><strong>${title}</strong><div class="relevance" role="group" aria-label="${title}">${values.map(v=>`<button type="button" data-screen-field="${key}" data-screen-value="${v}" aria-pressed="${current.screening?.[key]===v}">${v}</button>`).join('')}</div></div>`).join(''):''}
    ${id === 'C2' ? `<div class="chips">${spans}<button class="outline small" id="group-span" ${selectionTarget() ? '' : 'disabled'}>+ Mark group span</button></div>` : ''}
    ${id !== 'C1' && !labeledTargets(current).length ? `<button id="cycle-none" class="outline small" aria-pressed="${current.kind === 'none'}">${paragraphQuestions().length ? 'No applicable sample labels' : 'No applicable labels'}</button>` : ''}
    <span id="cycle-error" role="alert"></span></section>`;
  const body = $('annotation').querySelector('.annotation-body');
  if (id === 'C1') body.replaceChildren();
  body.insertAdjacentHTML('afterbegin', panel);
  $('page-description').textContent = screeningOnly()?'Screen each sentence once against the study criteria.':passes ? (id === 'C2' ? 'Complete groups and spans for all samples to unlock C3.' : 'Review speech acts across all samples.') : 'Review each sample in three cycles. A sample is ready after all three are saved.';
  $('inspector-title').textContent = passes ? 'Annotation progress' : 'Three-cycle review';
  $('sample-status').textContent = id + (complete ? ' · Saved' : ' · In progress');
  $('skip-sample').hidden = true;
  $('attach').hidden = id === 'C1';
  $('save-sample').disabled = false;
  $('clear-annotations').textContent = 'Clear cycle';
  $('clear-annotations').disabled = !hasAnnotations(current) && !current.groupSpans?.length;
  $('save-sample').textContent = 'Save cycle';
  $('save-sample').title = 'Save this screening and stay here';
  if (id !== 'C3') {
    for (const button of document.querySelectorAll('#save-next, [data-step="1"]')) {
      button.title = passes ? 'Save and continue to the next unfinished sample or pass' : id === 'C1' ? 'Save and continue to C2' : 'Save and continue to C3';
    }
  }
  if(screeningOnly())$('reading-status').textContent=complete?'C1 saved.':'Answer all five questions, then save.';
  else if (id === 'C1') $('reading-status').textContent = 'Choose a relevance assessment, then save to continue to C2.';
  if (id === 'C2' && selectionTarget()) $('reading-status').textContent = 'Choose Mark group span to record the highlighted words.';
}
