function addPassage() {
  let docs = [{raw: '', title: '', source: '', metadata: {}}];
  let active = 0, index = 0, items = [], busy = false;
  dialog('Add source data', `<div class="import-box">
    <label class="field">Choose one or more TXT files or one CSV<input type="file" id="source-file" multiple accept=".txt,.csv,text/plain,text/csv"></label>
    <p class="hint">Or paste a passage below. Files stay separate, so context never crosses documents.</p>
    <label class="field" id="import-doc-field" hidden>Review document<select id="import-doc"></select></label>
    <label class="field" id="csv-column-field" hidden>Text column<select id="csv-column"></select></label>
    <div class="import-pair"><label class="field">Title<input name="title" maxlength="120" placeholder="Untitled passage"></label>
    <label class="field">Source<input name="source" placeholder="Archive, date or reference"></label></div>
    <div id="import-options">
      <div class="import-pair"><label class="field">Annotate by<select name="segmentation">
        <option value="sentence">Sentence</option><option value="paragraph">Paragraph</option><option value="line">Original line</option>
      </select></label>
      <label class="field">Context on each side<select id="import-radius">${[0,1,2,3].map(n=>`<option value="${n}" ${n===3?'selected':''}>${n || 'No'} ${n===1?'sentence':'sentences'}</option>`).join('')}</select></label></div>
      <label class="check-field"><input type="checkbox" id="join-wraps" checked>Join wrapped lines and repair split words</label>
      <label class="check-field"><input type="checkbox" id="remarks" checked>Keep parliamentary reactions as context only</label>
    </div>
    <label class="field" id="raw-field">Source text<textarea name="text" rows="4" placeholder="Paste text here…"></textarea></label>
    <p class="hint" id="source-status" role="status"></p>
    <section id="import-review" hidden>
      <div class="import-nav"><strong id="import-position"></strong><button type="button" class="outline small" id="import-prev">Previous</button><button type="button" class="outline small" id="import-next">Next</button></div>
      <div id="import-fields"></div>
      <details id="import-edit"><summary>Edit prepared text</summary><p class="hint">Edits apply to this document. Edits are kept separately for each cleanup mode. Editing the source resets them.</p>
      <textarea aria-label="Prepared text" id="prepared-text" rows="6"></textarea></details>
    </section>
    <button class="outline small" type="button" id="import-download">Download samples CSV</button>
    <p class="hint" id="import-error" role="alert"></p>
  </div>`, 'Add data', () => {
    if (busy || !items.length || items.some(item => !item.sampleUnits.length)) return false;
    const added = items.map((item, i) => ({...item, id: 'passage-' + crypto.randomUUID(),
      title: docs[i].title.trim() || 'Untitled passage', source: docs[i].source.trim() || 'User passage'}));
    state.passages.push(...added);
    selectPassage(added[0].id);
    save();
    return true;
  });
  const form = $('modal').querySelector('form');
  const submit = form.querySelector('[type=submit]');
  const {title, source, text, segmentation} = form.elements;
  const fileInput = $('source-file'), picker = $('import-doc'), column = $('csv-column');
  const join = $('join-wraps'), remarks = $('remarks'), radius = $('import-radius');
  const prepared = $('prepared-text'), csvButton = $('import-download');
  const status = $('source-status'), error = $('import-error');
  function review() {
    const item = items[active];
    const count = item.sampleUnits.length;
    $('import-review').hidden = !count && docs[active].edited?.[mode()] === undefined;
    $('import-prev').disabled = index <= 0;
    $('import-next').disabled = index >= count - 1;
    $('import-position').textContent = count ? `Sample ${index + 1} of ${count}` : 'No samples';
    const unit = item.sampleUnits[index];
    const names = ['Before', 'Text to annotate', 'After'];
    $('import-fields').innerHTML = unit ? sampleFields(item, unit, contextForSample(item, index)).map((value, i) =>
      `<div><div class="eyebrow">${names[i]}</div><div dir="auto">${h(value || '—')}</div></div>`).join('') : '';
  }
  function mode() { return segmentation.value === 'line' ? 'line' : join.checked ? 'clean' : 'raw'; }
  function refresh() {
    error.textContent = '';
    const line = segmentation.value === 'line';
    join.disabled = remarks.disabled = line;
    const doc = docs[active];
    $('import-options').hidden = $('raw-field').hidden = $('import-edit').hidden = Boolean(doc.rows);
    items = docs.map(d => {
      if (d.rows) return csvSamples(d.rows, Number(column.value));
      const body = d.edited?.[mode()] ?? (!line && join.checked ? cleanTranscript(d.raw) : d.raw);
      return transcriptSamples(body, segmentation.value, d.metadata, Number(radius.value), !remarks.checked);
    });
    index = Math.min(index, Math.max(0, items[active].sampleUnits.length - 1));
    if (prepared.value !== items[active].text) prepared.value = items[active].text;
    const total = items.reduce((sum, item) => sum + item.sampleUnits.length, 0);
    const empty = items.findIndex(item => !item.sampleUnits.length);
    submit.disabled = csvButton.disabled = busy || empty !== -1;
    submit.textContent = total ? 'Add ' + total + (total === 1 ? ' sample' : ' samples') : 'Add data';
    status.textContent = empty !== -1 && (docs[empty].raw || docs[empty].title)
      ? 'No samples in ' + (docs[empty].title || 'this text') + '. Check the text and options.'
      : total ? `${docs.length} document${docs.length === 1 ? '' : 's'} · ${total} samples. ${doc.rows ? 'Each row is a separate sample. Context comes from the CSV.' : 'Review word joins and sentence boundaries before adding.'}`
      : 'CSV files can include text, context_before, context_after, speaker, date, language, source_id and modern_text.';
    review();
  }
  function display(i) {
    active = i;
    index = 0;
    const d = docs[i];
    title.value = d.title;
    source.value = d.source;
    text.value = d.raw;
    $('import-doc-field').hidden = docs.length < 2;
    $('csv-column-field').hidden = !d.rows;
    if (d.rows) {
      column.replaceChildren(...d.rows[0].map((heading, n) => new Option(heading || 'Column ' + (n+1), n)));
      column.selectedIndex = Math.max(0, d.rows[0].findIndex(x => /^(text|sentence|sample|passage)$/i.test(x.trim())));
    }
    refresh();
  }
  title.oninput = () => { docs[active].title = title.value; };
  source.oninput = () => { docs[active].source = source.value; };
  text.oninput = () => {docs[active].raw = text.value; delete docs[active].edited; refresh();};
  prepared.oninput = () => {(docs[active].edited ??= {})[mode()] = prepared.value; refresh();};
  picker.onchange = () => display(picker.selectedIndex);
  join.onchange = segmentation.onchange = remarks.onchange = radius.onchange = column.onchange = refresh;
  $('import-prev').onclick = () => {index--; review();};
  $('import-next').onclick = () => {index++; review();};
  csvButton.onclick = () => {
    const fields = Object.keys(wp3Fields);
    const rows = items.flatMap(item => item.sampleUnits.map((unit, i) =>
      [...sampleFields(item, unit, contextForSample(item, i)), ...fields.map(key => unit.metadata?.[key])]));
    downloadFile(new Blob([encodeCsv(['context_before','text','context_after',...fields], rows)], {type:'text/csv;charset=utf-8'}), 'histobias-samples.csv');
  };
  fileInput.onchange = async () => {
    const files = Array.from(fileInput.files);
    if (!files.length) return;
    busy = submit.disabled = csvButton.disabled = fileInput.disabled = true;
    error.textContent = '';
    try {
      if (files.some(f => !/\.(txt|csv)$/i.test(f.name))) throw Error('Select TXT files or a CSV file.');
      if (files.length > 1 && files.some(f => /\.csv$/i.test(f.name))) throw Error('Upload each CSV separately. You can select multiple TXT files together.');
      if (files.reduce((size, f) => size + f.size, 0) > 2 * 1024 * 1024) throw Error('Choose a batch of up to 2 MB.');
      const loaded = await Promise.all(files.map(async file => {
        const raw = (await file.text()).replace(/\r\n?/g, '\n');
        if (!raw.trim()) throw Error(file.name + ' is empty.');
        const doc = {...sourceIdentity(file.name), raw};
        if (/\.csv$/i.test(file.name)) {
          doc.rows = parseCsv(raw);
          if (doc.rows.length < 2) throw Error('The CSV needs a header row and at least one data row.');
        }
        return doc;
      }));
      if (!form.isConnected) return;
      docs = loaded;
      picker.replaceChildren(...files.map((file, i) => new Option(file.name, i)));
      busy = false;
      display(0);
    } catch (e) {
      fileInput.value = '';
      submit.disabled = csvButton.disabled = true;
      error.textContent = e.message || 'Could not load files.';
    } finally {
      busy = fileInput.disabled = false;
      if (form.isConnected && !error.textContent) submit.disabled = csvButton.disabled = items.some(item => !item.sampleUnits.length);
    }
  };
  display(0);
}
