// Agreement comparisons operate on the same read-only exports as the preview.
function agreementSignature(data) {
  const plan = data.cyclePlan;
  const sections = [...(data.categories || [])].sort();
  return JSON.stringify([data.schemaVersion, data.schema?.name, plan?.iteration,
    plan ? data.workflowDirection : 'classic', plan?.criteria || '',
    sections.map(key => [key, plan?.mapping?.[key]]),
    (data.schema?.categories || []).filter(c => sections.includes(c.id)).map(c =>
      [c.id, c.level, c.labels.map(l => [l.code, l.parent, l.description]).sort()]).sort()]);
}

function agreementUnits(data, isFinished) {
  const items = new Map();
  for (const p of data.passages) {
    const draft = p.annotations.A;
    const records = new Map();
    const paragraphReady = new Map();
    for (const entry of draft?.sentences || []) {
      const unit = p.units[entry.index];
      if (!unit || ['skipped','criteria_missing'].includes(entry.decision)) continue;
      const saved = entry.cycle ? entry.saved : entry.saved ?? isFinished(draft, entry.index, unit.paragraph, data.workflowDirection);
      if (saved) records.set([entry.index, entry.cycle].join('/'), entry);
    }
    const add = (phase, start, end, entry, number) => {
      const key = [phase,start,end].join('/');
      recordsByRange.set(key,{entry,phase,number,start,end,passage:p});
    };
    const recordsByRange = new Map();
    p.units.forEach((unit, index) => {
      for (const cycle of data.cyclePlan ? data.workflowOrder : [null]) {
        const entry = records.get([index,cycle].join('/'));
        add(cycle || 'Sample', unit.start, unit.end, entry, index + 1);
        if (cycle === 'C3' || !cycle) paragraphReady.set(unit.paragraph,
          paragraphReady.get(unit.paragraph) !== false && Boolean(entry));
      }
    });
    for (const entry of draft?.paragraphs || []) {
      if (paragraphReady.get(entry.index)) add('Paragraph', entry.start, entry.end, entry, entry.index + 1);
    }
    items.set(p.id,{text:p.text,recordsByRange});
  }
  return items;
}

function agreementFeatures(entry) {
  const codes = new Set(), spans = new Set();
  const mark = (kind, range) => spans.add(JSON.stringify([kind,range.start,range.end]));
  for (const span of entry.groupSpans || []) mark('group',span);
  for (const target of entry.objects || []) {
    for (const label of target.codes) {
      const code = label.value || label.code;
      codes.add(code);
      if (target.anchor && target.scope !== 'paragraph') mark(code,target.anchor);
      for (const span of label.evidence || []) mark(code,span);
    }
  }
  return {codes,spans,decision:entry.decision || ''};
}

// Nominal ratings use the complete decision and sorted set of codes as one category.
// All raters contribute to every included sample, so every pair has the same denominator.
function nominalScores(votes, raters) {
  const pooled = new Map();
  let matching = 0;
  for (const row of votes) {
    const counts = new Map();
    for (const value of row) {
      matching += counts.get(value) || 0;
      counts.set(value, (counts.get(value) || 0) + 1);
      pooled.set(value, (pooled.get(value) || 0) + 1);
    }
  }
  const total = votes.length * raters;
  const pairs = total * (raters - 1) / 2;
  const observed = pairs ? matching / pairs : null;
  let different = 0;
  for (const count of pooled.values()) different += count * (total - count);
  return {observed,
    fleiss: different ? 1 - (1 - observed) * total * total / different : null,
    alpha: different ? 1 - (1 - observed) * total * (total - 1) / different : null};
}

function compareAnnotations(left, right, isFinished) {
  return compareGroup([left,right],isFinished);
}

function compareGroup(data, isFinished) {
  const raters = data.length;
  if (raters < 2) throw Error('Choose at least two annotators.');
  if (new Set(data.map(item => item.language).filter(Boolean)).size > 1) {
    throw Error('Choose assignments in the same language.');
  }
  if (new Set(data.map(agreementSignature)).size !== 1) {
    throw Error('Choose assignments from the same iteration with matching guidelines, categories and cycle mapping.');
  }
  const [base,...others] = data.map(d => agreementUnits(d,isFinished));
  const groups = new Map();
  for (const [id, source] of base) {
    const rest = others.map(items => items.get(id));
    if (rest.some(item => !item || item.text !== source.text)) continue;
    for (const [key, first] of source.recordsByRange) {
      const records = [first,...rest.map(p=>p.recordsByRange.get(key))];
      if (records.some(r => !r)) continue;
      const {phase} = first;
      if (!groups.has(phase)) groups.set(phase,{phase, shared:0, rows:[], matches:0, hits:0, spans:0, labels:new Map()});
      const group = groups.get(phase);
      group.shared++;
      const entries = records.map(r=>r.entry);
      if (entries.some(entry=>!entry)) continue;
      const features = entries.map(agreementFeatures);
      const ratings = features.map(f => JSON.stringify([f.decision,[...f.codes].sort()]));
      const sameLabels = new Set(ratings).size === 1;
      const counts = new Map();
      for (const feature of features) {
        for (const code of feature.codes) if (!group.labels.has(code)) group.labels.set(code,{code});
        for (const span of feature.spans) {
          group.hits += counts.get(span) || 0;
          counts.set(span,(counts.get(span) || 0)+1);
          group.spans += raters - 1;
        }
      }
      const sameSpans = [...counts.values()].every(count=>count===raters);
      group.rows.push({...first,entries,ratings,features,sameLabels,sameSpans});
      group.matches += Number(sameLabels);
    }
  }
  if (!groups.size) throw Error('No matching samples. Choose assignments created from the same source passages and segmentation.');
  for (const group of groups.values()) {
    const n = group.rows.length;
    group.rate = n ? group.matches / n : null;
    group.f1 = group.spans ? 2 * group.hits / group.spans : null;
    Object.assign(group,nominalScores(group.rows.map(r=>r.ratings),raters));
    for (const label of group.labels.values()) {
      const votes = group.rows.map(r=>r.features.map(f=>f.codes.has(label.code)));
      const scores = nominalScores(votes,raters);
      label.rate = scores.observed;
      label.fleiss = scores.fleiss;
      label.alpha = scores.alpha;
      label.uses = data.map((_,i)=>votes.filter(row=>row[i]).length);
      label.both = votes.filter(row=>row.every(Boolean)).length;
      if (raters === 2) {
        const [a,b] = label.uses;
        const expectedDifferent = a*(n-b) + b*(n-a);
        label.kappa = expectedDifferent ? 1 - n*(a+b-2*label.both)/expectedDifferent : null;
      }
    }
  }
  return [...groups.values()];
}

if (typeof module !== 'undefined') module.exports = {compareAnnotations, compareGroup, nominalScores};

function setupAgreement(links) {
  const panel = $('agreement');
  const choices = links.filter(item => hosted || item.received);
  const title = item => [item.language?.toUpperCase(), item.annotatorName || item.assignee, item.email, item.name,
    item.iteration && 'Iter. ' + item.iteration, item.id.slice(0,6)].filter(Boolean).join(' · ');
  panel.innerHTML = `<div class="panel-head"><h2>Inter-annotator agreement</h2><span class="badge" id="rater-count">Pairwise</span></div>
    <div class="agreement-body">
      <p class="hint">${choices.length < 2 ? 'Create two assignments for different annotators using the same passages and iteration.' + (hosted ? '' : ' Import both returned JSON files here.') :
      'Choose one assignment per annotator from the same iteration. Only samples saved by everyone selected count.'}</p>
      ${choices.length < 2 ? '' : `<div id="rater-selectors"></div><div class="object-tabs"><button type="button" class="outline" id="add-rater">+ Add annotator</button><button type="button" class="primary" id="compare-assignments">Compare</button></div>
      <p class="hint" id="agreement-status" role="status"></p><div id="agreement-results"></div>`}
    </div>`;
  if (choices.length < 2) return;
  const button = $('compare-assignments');
  const status = $('agreement-status'), results = $('agreement-results');
  const person = item => (item.email || item.assignee || item.annotatorName || item.id).trim().toLowerCase();
  const selectors = $('rater-selectors');
  const add = $('add-rater');
  const selected = () => [...selectors.querySelectorAll('select')].map(select=>choices[select.selectedIndex]);
  function reset() {
    results.replaceChildren();
    const people = selected();
    $('rater-count').textContent = people.length === 2 ? 'Pairwise' : people.length + ' annotators';
    button.disabled = new Set(people.map(person)).size !== people.length;
    add.disabled = people.length >= new Set(choices.map(person)).size;
    status.textContent = button.disabled ? 'Select different annotators.' : '';
  }
  function addRater() {
    const existing = selected();
    const row = document.createElement('div');
    row.className = 'rater-row';
    const select = document.createElement('select');
    select.setAttribute('aria-label','Annotator assignment');
    for (const item of choices) select.add(new Option(title(item),item.id));
    const unused = item => !existing.some(other=>person(item)===person(other));
    const preferred = choices.findIndex(item => unused(item) && choices[0].iteration === item.iteration && choices[0].language === item.language);
    select.selectedIndex = Math.max(0, preferred >= 0 ? preferred : choices.findIndex(unused));
    select.onchange = reset;
    row.append(select);
    if (existing.length >= 2) {
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'outline small';
      remove.textContent = 'Remove';
      remove.onclick = () => { row.remove(); reset(); };
      row.append(remove);
    }
    selectors.append(row);
    reset();
  }
  addRater();
  addRater();
  add.onclick = addRater;
  button.onclick = async () => {
    const people = selected();
    const controls = panel.querySelectorAll('select,button');
    controls.forEach(c=>c.disabled=true);
    results.replaceChildren();
    status.textContent = 'Loading saved responses…';
    try {
      const data = await Promise.all(people.map(item => readAdminResponses(item.id)));
      const groups = compareGroup(data,sampleFinished);
      const differentContext = data[0].workflowDirection === 'passes' &&
        new Set(data.map(d=>d.cyclePlan.showC2Context !== false)).size > 1;
      status.textContent = 'Compared at ' + new Date().toLocaleTimeString() + '. Select Compare again to update.' +
        (differentContext ? ' C2 visibility differed during C3.' : '');
      renderAgreement(results,groups,people.map(item => item.annotatorName || item.assignee || item.email || item.name));
    } catch (error) {status.textContent = error.message || 'Could not load this comparison.';}
    finally {
      controls.forEach(c=>c.disabled=false);
      add.disabled = people.length >= new Set(choices.map(person)).size;
    }
  };
}

function renderAgreement(root, groups, names) {
  const rate = value => value == null ? '—' : (100 * value).toFixed(1) + '%';
  const score = value => value == null ? '—' : value.toFixed(3);
  const multi = names.length > 2;
  const heading = phase => cycleTitles[phase] ? phase + ' · ' + cycleTitles[phase] : phase;
  root.innerHTML = `<div class="agreement-cards">${groups.map((g,i) =>
    `<button type="button" data-agreement-index="${i}"><strong>${heading(g.phase)}</strong>
      <span class="agreement-number">${rate(g.rate)}</span> ${multi ? 'unanimous label agreement' : 'label agreement'}
      <small>${g.matches} matches / ${g.rows.length} reviewed by all</small>
      ${multi ? `<small>Mean pairwise agreement · ${rate(g.observed)}</small><small>Fleiss’ κ · ${score(g.fleiss)} &nbsp; Krippendorff’s α · ${score(g.alpha)}</small>` : ''}
      <small>${g.phase === 'Paragraph' ? 'Shared decisions only' : g.shared + ' shared samples · ' + (g.shared-g.rows.length) + ' excluded'}</small>
      ${g.phase === 'Paragraph' ? '' : `<small>Exact span F1 · ${rate(g.f1)}</small>`}</button>`).join('')}</div>
    <details class="agreement-method"><summary>How agreement is calculated</summary>
      <p>A match requires the same decision and set of label values across the sample. Order, notes, object names and duplicate labels are ignored. Drafts, skips and missing criteria are excluded. Samples must share the source ID, passage text and offsets.</p>
      <p>Unanimity requires everyone to agree. Mean pairwise agreement counts matching pairs across all fully rated samples. Fleiss’ κ and nominal Krippendorff’s α treat each distinct decision and label set as a category. All metrics use the same complete cases. A dash means the metric is undefined.</p>
      <p>Across all pairs, exact span F1 is twice the matching spans divided by the combined span count. Group spans match by boundaries. Label anchors and evidence also require the same label. No spans gives a dash.</p>
      <p>Each label is scored as present or absent, including agreements on absence. The label table shows pairwise agreement, with Cohen’s κ for two annotators or Fleiss’ κ and nominal α for groups. Check the sample count before interpreting a rate.</p>
      <p>Paragraph decisions count once, only when all recorded a response and saved all samples in that paragraph.</p>
    </details><div class="agreement-detail"></div>`;
  const detail = root.querySelector('.agreement-detail');
  const buttons = root.querySelectorAll('[data-agreement-index]');
  function select(index) {
    const g = groups[index];
    buttons.forEach((button,i) => button.setAttribute('aria-pressed',String(i===index)));
    if (!g.rows.length) {
      detail.innerHTML = '<p class="hint">No shared saved responses yet for this stage. Compare again after all selected annotators save the same sample.</p>';
      return;
    }
    const conflicts = g.rows.filter(row => !row.sameLabels || !row.sameSpans);
    const labels = [...g.labels.values()].sort((a,b)=>a.rate-b.rate);
    detail.innerHTML = `<h3>${heading(g.phase)}</h3>
      ${labels.length ? `<details class="agreement-method"><summary>Agreement by label · ${labels.length}</summary>
        <div class="preview-table"><table><thead><tr><th>Label</th><th>Uses by annotator</th><th>All used</th><th>Agreement</th>${multi ? '<th>Fleiss’ κ</th><th>α</th>' : '<th>Cohen’s κ</th>'}</tr></thead>
        <tbody>${labels.map(l => `<tr><th>${h(l.code)}</th><td>${l.uses.join(' / ')}</td><td>${l.both}</td><td>${rate(l.rate)}</td><td>${score(multi ? l.fleiss : l.kappa)}</td>${multi ? `<td>${score(l.alpha)}</td>` : ''}</tr>`).join('')}</tbody></table></div></details>` : ''}
      <div class="agreement-filter"><strong>${conflicts.length} of ${g.rows.length} to discuss</strong>
        <label class="check-field"><input type="checkbox" ${conflicts.length ? 'checked' : ''}>Differences only</label></div>
      <div class="preview-table"><table style="min-width:${Math.max(660,310+names.length*215)}px"><thead><tr><th>Source text</th>${names.map((name,i)=>`<th>${i+1} · ${h(name)}</th>`).join('')}</tr></thead><tbody></tbody></table></div>`;
    const filter = detail.querySelector('input');
    const body = detail.querySelector('.agreement-filter + div tbody');
    filter.onchange = () => {
      body.innerHTML = (filter.checked ? conflicts : g.rows).map(row => {
        const differences = [!row.sameLabels && 'Labels or decision', !row.sameSpans && 'Spans'].filter(Boolean).join(' · ');
        return `<tr><th scope="row"><small>${h(row.passage.title)} · ${g.phase === 'Paragraph' ? 'Paragraph' : 'Sample'} ${row.number}</small>
          <p dir="auto">${h(row.passage.text.slice(row.start,row.end))}</p><span class="badge">${differences || 'Match'}</span></th>
          ${row.entries.map(entry=>`<td>${responseDetails(row.passage,entry) || 'No labels'}</td>`).join('')}</tr>`;
      }).join('') || '<tr><td colspan="3">No differences for this stage.</td></tr>';
    };
    filter.onchange();
  }
  buttons.forEach((button,i) => button.onclick = () => select(i));
  select(Math.max(0,groups.findIndex(g=>g.rows.length)));
}
