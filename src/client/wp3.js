// WP3 reference material and optional pilot additions. Existing schemas stay independent.

const wp3Fields = {
  modern_text: 'Modern wording', language: 'Language', domain: 'Domain',
  date: 'Date', period: 'Period', speaker: 'Speaker', historical_context: 'Historical context',
  source_id: 'Source ID', party: 'Party', ppc_source: 'PPC source', ppc_row_index: 'PPC row', candidate_id: 'Sample ID', country:'Country', house:'Chamber',
  doc_type:'Document type', granularity:'Source unit', shard:'Parquet file', file_row:'Row within file'
};

function sourceMetadata(columns, row, textColumn) {
  const aliases = {date: 'ppc_date', source_id: 'ppc_document_id', modern_text: 'simplified_text'};
  const values = {};
  for (const field of Object.keys(wp3Fields)) {
    const index = columns.includes(field) ? columns.indexOf(field) : columns.indexOf(aliases[field]);
    if (index >= 0 && index !== textColumn && row[index]?.trim()) values[field] = row[index].trim();
  }
  return Object.keys(values).length ? {metadata: values} : {};
}

function sourceDetails({metadata = {}}) {
  const fields = Object.keys(wp3Fields).filter(key => key !== 'modern_text' && metadata[key]);
  if (!fields.length) return '';
  const summary = ['date', 'period', 'language', 'domain'].map(key => metadata[key]).filter(Boolean).join(' · ');
  return `<details class="source-details"><summary>Source details <span>${h(summary)}</span></summary>
    <dl>${fields.map(key => `<dt>${wp3Fields[key]}</dt><dd dir="auto">${h(metadata[key])}</dd>`).join('')}</dl></details>`;
}

function modernWording(item, {metadata, start, end}) {
  if (!metadata?.modern_text) return '';
  const same = item.text.slice(start, end) === metadata.modern_text;
  return `<section class="modern-wording"><div class="reading-label">Modern wording <span>Reference only</span></div>
    <p dir="auto">${same ? 'Identical to the original.' : h(metadata.modern_text)}</p></section>`;
}

const inferencePilot = [
  ['Group reference','Sentence','reference',[
    ['explicit','Explicit group','The words name a social group.'],
    ['implicit','Implicit group','The target is recoverable from context without a literal group mention. Name the inferred group without inventing a span.'],
    ['unspecified','Underspecified group','A group is suggested but its identity cannot be established.'],
    ['absent','Absent group','No group is invoked in context.']
  ]],
  ['Expression of bias','Sentence','expression',[
    ['explicit','Explicit bias','The attributed biased proposition is stated directly.'],
    ['implicit','Implicit bias','Context supports a biased inference beyond what is said.'],
    ['mixed','Mixed expression','Both direct and inferred biased propositions occur.'],
    ['absent','No supported bias','No biased proposition is supported. Mention alone is insufficient.'],
    ['uncertain','Uncertain bias','Competing interpretations remain plausible.']
  ]],
  ['Inference mechanism','Sentence','inference',[
    ['insinuation','Insinuation','The speaker indirectly suggests a potentially discrediting claim. Record an alternative reading.'],
    ['presupposition','Presupposition','An assumption is presented as already accepted.'],
    ['implicature','Implicature','The proposition follows from pragmatic context, without being asserted.'],
    ['euphemism','Euphemism','Indirect wording softens or disguises a claim.'],
    ['metaphor','Metaphorical framing','A comparison invites an inference about a group.'],
    ['other','Other inference','Explain the mechanism in the notes.']
  ]],
  ['Context needed','Sentence','context',[
    ['sentence','Sentence alone','The target text is sufficient.'],
    ['discourse','Surrounding discourse','Nearby turns or sentences are necessary.'],
    ['history','Historical knowledge','The interpretation relies on events or usage in the period.'],
    ['local','Country-specific knowledge','Local institutions or political references are necessary.']
  ]],
  ['Interpretation confidence','Sentence','confidence',Array.from({length:5},(_,i)=>[String(i+1),['Very low','Low','Moderate','High','Very high'][i],'Confidence in the reading, independent of bias severity.'])]
];

const inferenceFields = {group:'Inferred group', proposition:'Implied proposition', alternative:'Alternative reading'};
function inferenceInputs(entry,readonly) {
  const sections = cycleSections();
  const keys = [];
  for (const {code,section} of codes) {
    if (!sections.has(section)) continue;
    if (code === 'wp3.reference.implicit') keys.push('group');
    if (code === 'wp3.inference.insinuation') keys.push('proposition','alternative');
  }
  if (!keys.length) return '';
  return `<details class="interpretation" ${entry.inference ? 'open' : ''}><summary>Implicit references &amp; interpretations</summary>
    <p class="hint">Use sentence labels for unnamed targets. Only highlight literal evidence. Distinguish quoted views from endorsement.</p>
    ${keys.map(key=>`<label class="field">${inferenceFields[key]}<textarea rows="2" maxlength="800" data-inference="${key}" ${readonly?'readonly':''}>${h(entry.inference?.[key])}</textarea></label>`).join('')}</details>`;
}

const wp3Pilot = [
  ...inferencePilot,
  ['Bias expression', 'Sentence', 'bias', [
    ['stereotype', 'Stereotype', 'A trait is generalized to a group.'],
    ['exclusion', 'Exclusion', 'The statement restricts participation or access on the basis of group membership.'],
    ['devaluation', 'Devaluation', 'The statement presents a group as inferior or less worthy.'],
    ['unclear', 'Unclear', 'The context leaves the presence of bias unresolved.']
  ]],
  ['Sentiment toward group', 'Sentence', 'sentiment', [
    ['positive', 'Positive', 'The language conveys approval or concern for the group.'],
    ['negative', 'Negative', 'The language conveys hostility or disapproval toward the group.'],
    ['neutral', 'Neutral', 'The description expresses no clear evaluative tone.'],
    ['mixed', 'Mixed', 'Both favorable and unfavorable language target the same group.']
  ]],
  ['Solidarity', 'Sentence', 'solidarity', [
    ['support', 'Supports access', 'The speaker supports sharing resources or opportunities with the group.'],
    ['restrict', 'Restricts access', 'The speaker argues for withholding resources or opportunities from the group.'],
    ['mixed', 'Mixed', 'The statement supports access in one respect and limits it in another.']
  ]],
  ['Deservingness', 'Sentence', 'deserving', [
    ['yes', 'Deserving', 'The group is presented as entitled to support.'],
    ['no', 'Undeserving', 'The group is presented as unworthy of support.']
  ]],
  ['Linguistic device', 'Span', 'device', [
    ['irony', 'Irony', 'Context suggests the intended meaning differs from the literal words.'],
    ['metaphor', 'Metaphor', 'A comparison frames the target in terms of something else.'],
    ['contrast', 'Contrast', 'Two groups or situations are explicitly contrasted.']
  ]],
  ['Ambiguity', 'Sentence', 'ambiguity', [
    ['low', 'Low ambiguity', 'The available context strongly supports one interpretation.'],
    ['high', 'High ambiguity', 'Several plausible interpretations remain in context.']
  ]],
  ['Viewpoint attribution', 'Sentence', 'voice', [
    ['own', 'Speaker’s view', 'The speaker presents the position as their own.'],
    ['reported', 'Reported view', 'The speaker quotes or reports someone else’s view.'],
    ['assumed', 'Assumed view', 'The speaker attributes a presumed position to others.'],
    ['unclear', 'Unclear holder', 'The text does not establish whose position this is.']
  ]]
];

// Keep stable schema IDs for data exchange. Only the label picker uses short codes.
const wp3DisplayCodes = new Map(wp3Pilot.flatMap(([, , family, labels]) => {
  const prefix = {expression:'expr', confidence:'conf', context:'ctx', solidarity:'sol'}[family] || family.slice(0,3);
  return labels.map(([key]) => {
    const short = {explicit:'Exp', implicit:'Impl', unspecified:'Unsp', absent:'Abs'}[key]
      || key[0].toUpperCase()+key.slice(1,4);
    return ['wp3.'+family+'.'+key, prefix+' '+short];
  });
}));
function pilotCategory([name, level, prefix, labels], id) {
  return {id, name, level, labels: labels.map(([suffix, title, description]) =>
    ({code: 'wp3.' + prefix + '.' + suffix, name: title, description, parent: ''}))};
}

function showWp3Guide() {
  dialog('WP3 · Reading bias in context', `<section class="wp3-example">
    <p class="hint">Illustrative example adapted from the WP3 proposal</p>
    <blockquote>“We need to protect women, so we cannot allow them to work in such jobs because women are more fragile than men.”</blockquote>
    <dl>
      <dt>Target group</dt><dd>Women. The statement generalizes a trait to the group.</dd>
      <dt>Sentiment</dt><dd>“Protect” conveys apparent concern.</dd>
      <dt>Solidarity</dt><dd>“Cannot allow” restricts access to employment.</dd>
      <dt>Bias</dt><dd>“More fragile” presents a gender stereotype as the reason for exclusion.</dd>
      <dt>Viewpoint</dt><dd>Check the surrounding sentences. Another speaker might be quoting this position to dispute it.</dd>
    </dl>
    <p>Use the assigned codebook for decisions. The proposal describes candidate dimensions. It does not define a final relevance rule.</p>
    </section>`, 'Close', () => {});
}

function reviewWp3Pilot() {
  const existing = new Set(schemaEdit.categories.flatMap(category => category.labels.map(label => label.code)));
  const candidates = wp3Pilot.filter(([name, , prefix, labels]) =>
    !schemaEdit.categories.some(category => category.name.trim().toLowerCase() === name.toLowerCase()) &&
    !labels.some(([suffix]) => existing.has('wp3.' + prefix + '.' + suffix)));
  if (!candidates.length) return schemaStatus('The draft already includes the WP3 categories or their codes.');
  dialog('Review WP3 pilot categories', `<p>These are suggested labels for pilot testing. They have not been approved as a project codebook.</p>
    <p class="hint">Check for overlap with Stance and Reasoning. Keep your existing categories. Select additions for the draft, then review their definitions before saving.</p>
    ${candidates.map(([name, level, , labels], index) => `<label class="check-field"><input type="checkbox" name="pilot" value="${index}" checked>
      <span><strong>${name}</strong> · ${level}<br><span class="hint">${labels.map(([, title]) => title).join(' · ')}</span></span></label>`).join('')}
    <p id="pilot-status" role="status" class="hint"></p>`, 'Add to draft', options => {
      const categories = [...schemaEdit.categories];
      const used = new Set([...schemaDefinition.categories, ...categories].map(category => category.id));
      for (const label of state.retiredLabels || []) used.add(label.section);
      for (const index of options.getAll('pilot')) {
        const prefix = candidates[index][2];
        const chapter = prefix === 'reference' ? '1' : prefix === 'voice' ? '3' : '2';
        let number = 1;
        while (used.has(chapter + '.' + number)) number++;
        const id = chapter + '.' + number;
        used.add(id);
        const category = pilotCategory(candidates[index], id);
        for (const label of category.labels) label.isNew = true;
        categories.push(category);
      }
      if (categories.length === schemaEdit.categories.length || categories.length > 50) {
        $('pilot-status').textContent = 'Select at least one category and keep the total at 50 or fewer.';
        return false;
      }
      schemaCategoryIndex = schemaEdit.categories.length;
      schemaEdit.categories = categories;
      importedSchemaVersion = 'wp3-pilot';
      renderSchemaEditor();
      schemaStatus('Pilot categories added to this draft. Review them before saving.');
    });
}
