// Pairwise comparisons operate on the same read-only exports as the preview.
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

function compareAnnotations(left, right, isFinished) {
  if (agreementSignature(left) !== agreementSignature(right)) {
    throw Error('Choose assignments from the same iteration with matching guidelines, categories and cycle mapping.');
  }
  const b = agreementUnits(right,isFinished);
  const groups = new Map();
  for (const [id, source] of agreementUnits(left,isFinished)) {
    const other = b.get(id);
    if (!other || source.text !== other.text) continue;
    for (const [key, first] of source.recordsByRange) {
      const second = other.recordsByRange.get(key);
      if (!second) continue;
      const {phase} = first;
      if (!groups.has(phase)) groups.set(phase,{phase, shared:0, rows:[], matches:0, hits:0, spans:0, labels:new Map()});
      const group = groups.get(phase);
      group.shared++;
      if (!first.entry || !second.entry) continue;
      const a = agreementFeatures(first.entry), bFeatures = agreementFeatures(second.entry);
      const sameLabels = a.decision === bFeatures.decision && a.codes.size === bFeatures.codes.size &&
        [...a.codes].every(code => bFeatures.codes.has(code));
      const hits = [...a.spans].filter(span => bFeatures.spans.has(span)).length;
      const spans = a.spans.size + bFeatures.spans.size;
      group.rows.push({...first, left:first.entry, right:second.entry, sameLabels, sameSpans:2*hits === spans});
      group.matches += Number(sameLabels);
      group.hits += hits;
      group.spans += spans;
      for (const code of new Set([...a.codes,...bFeatures.codes])) {
        if (!group.labels.has(code)) group.labels.set(code,{code,left:0,right:0,both:0});
        const label = group.labels.get(code);
        label.left += Number(a.codes.has(code));
        label.right += Number(bFeatures.codes.has(code));
        label.both += Number(a.codes.has(code) && bFeatures.codes.has(code));
      }
    }
  }
  if (!groups.size) throw Error('No matching samples. Choose assignments created from the same source passages and segmentation.');
  for (const group of groups.values()) {
    const n = group.rows.length;
    group.rate = n ? group.matches / n : null;
    group.f1 = group.spans ? 2 * group.hits / group.spans : null;
    for (const label of group.labels.values()) {
      const {left:a, right:b, both} = label;
      const different = a + b - 2*both;
      const expectedDifferent = a*(n-b) + b*(n-a);
      label.rate = (n - different)/n;
      label.kappa = expectedDifferent ? 1 - n*different/expectedDifferent : null;
    }
  }
  return [...groups.values()];
}

if (typeof module !== 'undefined') module.exports = {compareAnnotations};

function setupAgreement(links) {
  const panel = $('agreement');
  const choices = links.filter(item => hosted || item.received);
  const title = item => [item.annotatorName || item.assignee, item.email, item.name,
    item.iteration && 'Iter. ' + item.iteration, item.id.slice(0,6)].filter(Boolean).join(' · ');
  panel.innerHTML = `<div class="panel-head"><h2>Inter-annotator agreement</h2><span class="badge">Pairwise</span></div>
    <div class="agreement-body">
      <p class="hint">${choices.length < 2 ? 'Create two assignments for different annotators using the same passages and iteration.' + (hosted ? '' : ' Import both returned JSON files here.') :
      'Choose two assignments from the same iteration. Only responses saved by both annotators count.'}</p>
      ${choices.length < 2 ? '' : `<div class="agreement-controls">
        <label class="field">Annotator A<select id="agreement-a"></select></label>
        <label class="field">Annotator B<select id="agreement-b"></select></label>
        <button type="button" class="primary" id="compare-assignments">Compare</button></div>
      <p class="hint" id="agreement-status" role="status"></p><div id="agreement-results"></div>`}
    </div>`;
  if (choices.length < 2) return;
  const a = $('agreement-a'), b = $('agreement-b'), button = $('compare-assignments');
  const status = $('agreement-status'), results = $('agreement-results');
  for (const select of [a,b]) for (const item of choices) select.add(new Option(title(item),item.id));
  const person = item => (item.email || item.assignee || item.annotatorName || '').trim().toLowerCase();
  const validPair = (x,y) => x.id !== y.id && (!person(x) || person(x) !== person(y));
  const preferred = choices.findIndex(item => validPair(choices[0],item) && choices[0].iteration === item.iteration);
  b.selectedIndex = preferred > 0 ? preferred : 1;
  function reset() {
    results.replaceChildren();
    button.disabled = !validPair(choices[a.selectedIndex],choices[b.selectedIndex]);
    status.textContent = button.disabled ? 'Select two different annotators.' : '';
  }
  a.onchange = b.onchange = reset;
  reset();
  button.onclick = async () => {
    const pair = [choices[a.selectedIndex], choices[b.selectedIndex]];
    button.disabled = a.disabled = b.disabled = true;
    results.replaceChildren();
    status.textContent = 'Loading saved responses…';
    try {
      const [left,right] = await Promise.all(pair.map(item => readAdminResponses(item.id)));
      const groups = compareAnnotations(left,right,sampleFinished);
      const differentContext = left.workflowDirection === 'passes' &&
        (left.cyclePlan.showC2Context !== false) !== (right.cyclePlan.showC2Context !== false);
      status.textContent = 'Compared at ' + new Date().toLocaleTimeString() + '. Select Compare again to update.' +
        (differentContext ? ' C2 visibility differed during C3.' : '');
      renderAgreement(results,groups,pair.map(item => item.annotatorName || item.assignee || item.email || item.name));
    } catch (error) {status.textContent = error.message || 'Could not load this comparison.';}
    finally {button.disabled = a.disabled = b.disabled = false;}
  };
}

function renderAgreement(root, groups, names) {
  const rate = value => value == null ? '—' : (100 * value).toFixed(1) + '%';
  const heading = phase => cycleTitles[phase] ? phase + ' · ' + cycleTitles[phase] : phase;
  root.innerHTML = `<div class="agreement-cards">${groups.map((g,i) =>
    `<button type="button" data-agreement-index="${i}"><strong>${heading(g.phase)}</strong>
      <span class="agreement-number">${rate(g.rate)}</span> label agreement
      <small>${g.matches} matches / ${g.rows.length} reviewed by both</small>
      <small>${g.phase === 'Paragraph' ? 'Shared decisions only' : g.shared + ' shared samples · ' + (g.shared-g.rows.length) + ' excluded'}</small>
      ${g.phase === 'Paragraph' ? '' : `<small>Exact span F1 · ${rate(g.f1)}</small>`}</button>`).join('')}</div>
    <details class="agreement-method"><summary>How agreement is calculated</summary>
      <p>A match requires the same decision and set of label values across the sample. Order, notes, object names and duplicate labels are ignored. Drafts, skips and missing criteria are excluded. Samples must share the source ID, passage text and offsets.</p>
      <p>Exact span F1 is twice the matching spans divided by the combined span count. Group spans match by boundaries. Label anchors and evidence also require the same label. No spans gives a dash.</p>
      <p>Each label is scored as present or absent, including agreements on absence. Cohen’s κ adjusts for chance and is undefined when both always make the same constant choice. Check the sample count before interpreting a rate.</p>
      <p>Paragraph decisions count once, only when both recorded a response and saved all samples in that paragraph.</p>
    </details><div class="agreement-detail"></div>`;
  const detail = root.querySelector('.agreement-detail');
  const buttons = root.querySelectorAll('[data-agreement-index]');
  function select(index) {
    const g = groups[index];
    buttons.forEach((button,i) => button.setAttribute('aria-pressed',String(i===index)));
    if (!g.rows.length) {
      detail.innerHTML = '<p class="hint">No shared saved responses yet for this stage. Compare again after both annotators save the same sample.</p>';
      return;
    }
    const conflicts = g.rows.filter(row => !row.sameLabels || !row.sameSpans);
    const labels = [...g.labels.values()].sort((a,b)=>a.rate-b.rate);
    detail.innerHTML = `<h3>${heading(g.phase)}</h3>
      ${labels.length ? `<details class="agreement-method"><summary>Agreement by label · ${labels.length}</summary>
        <div class="preview-table"><table><thead><tr><th>Label</th><th>A used</th><th>B used</th><th>Both used</th><th>Agreement</th><th>κ</th></tr></thead>
        <tbody>${labels.map(l => `<tr><th>${h(l.code)}</th><td>${l.left}</td><td>${l.right}</td><td>${l.both}</td><td>${rate(l.rate)}</td><td>${l.kappa == null ? '—' : l.kappa.toFixed(2)}</td></tr>`).join('')}</tbody></table></div></details>` : ''}
      <div class="agreement-filter"><strong>${conflicts.length} of ${g.rows.length} to discuss</strong>
        <label class="check-field"><input type="checkbox" ${conflicts.length ? 'checked' : ''}>Differences only</label></div>
      <div class="preview-table"><table><thead><tr><th>Source text</th><th>A · ${h(names[0])}</th><th>B · ${h(names[1])}</th></tr></thead><tbody></tbody></table></div>`;
    const filter = detail.querySelector('input');
    const body = detail.querySelector('.agreement-filter + div tbody');
    filter.onchange = () => {
      body.innerHTML = (filter.checked ? conflicts : g.rows).map(row => {
        const differences = [!row.sameLabels && 'Labels or decision', !row.sameSpans && 'Spans'].filter(Boolean).join(' · ');
        return `<tr><th scope="row"><small>${h(row.passage.title)} · ${g.phase === 'Paragraph' ? 'Paragraph' : 'Sample'} ${row.number}</small>
          <p dir="auto">${h(row.passage.text.slice(row.start,row.end))}</p><span class="badge">${differences || 'Match'}</span></th>
          ${[row.left,row.right].map(entry=>`<td>${responseDetails(row.passage,entry) || 'No labels'}</td>`).join('')}</tr>`;
      }).join('') || '<tr><td colspan="3">No differences for this stage.</td></tr>';
    };
    filter.onchange();
  }
  buttons.forEach((button,i) => button.onclick = () => select(i));
  select(Math.max(0,groups.findIndex(g=>g.rows.length)));
}
