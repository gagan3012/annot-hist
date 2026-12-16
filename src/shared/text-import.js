const segmenter = new Intl.Segmenter('en-u-ss-standard', {granularity: 'sentence'});
const contextRadius = 3;
function sentenceRanges(text, offset) {
  const ranges = [];
  let pendingStart = null;
  for (const {segment, index} of segmenter.segment(text)) {
    const start = pendingStart ?? (offset + index + segment.length - segment.trimStart().length);
    const end = offset + index + segment.trimEnd().length;
    // Some browser ICU builds split after titles even with standard suppression requested.
    if (end < offset + text.length && /\b(?:Mrs|Mr|Ms|Dr|Prof|Fr|Hr|Sr|Jr)\.$/i.test(segment.trimEnd())) {
      pendingStart = start;
      continue;
    }
    ranges.push({start, end});
    pendingStart = null;
  }
  return ranges;
}

// All offsets refer to the reviewed text, never to the wrapped source file.
function sourceIdentity(filename) {
  const stem = filename.replace(/\.[^.]+$/, '');
  const match = /^(BTP(\d+)-(\d+)_(\d{4})(?:-\d+)?)(?: \(\d+\))?$/i.exec(stem);
  if (!match) return {title: stem.slice(0, 120), source: filename, metadata: {source_id: stem}};
  const [, id, term, session, date] = match;
  return {title: id, source: 'Bundestag · ' + term + '. Wahlperiode · Sitzung ' + session + ' · ' + date,
    metadata: {source_id: id, date, language: 'de', domain: 'Bundestag'}};
}

function cleanTranscript(raw) {
  return raw.replace(/\r\n?/g, '\n').trim().split(/\n[ \t]*\n+/).map(block => block
    .replace(/(\p{L}+)([-\u00ad])[ \t]*\n[ \t]*(?=\p{L})/gu, (all, word, dash, index, input) => {
      const next = input.slice(index + all.length);
      const compound = /^\p{Lu}|^(?:und|oder|bzw)\b/u.test(next) || (/^rot$/i.test(word) && /^grün/i.test(next));
      return word + (dash === '-' && compound ? (/^(und|oder|bzw)\b/.test(next) ? '- ' : '-') : '');
    })
    .replace(/\u00ad/g, '').replace(/[ \t]*\n[ \t]*/g, ' ').trim()).join('\n\n');
}

function transcriptSamples(text, segmentation, metadata, radius, keepRemarks) {
  const sampleUnits = [];
  const sentences = [];
  let paragraph = 0;
  for (const match of text.matchAll(/[^\n]+(?:\n(?![ \t]*\n)[^\n]+)*/g)) {
    const body = match[0].trim();
    if (!body) continue;
    const paragraphStart = match.index + match[0].length - match[0].trimStart().length;
    const paragraphEnd = paragraphStart + body.length;
    const sections = [];
    let cursor = 0;
    // Keep transcript reactions verbatim in context without assigning them to the main speaker.
    if (!keepRemarks && segmentation !== 'line') {
      for (const remark of body.matchAll(/\((?:Beifall|Zuruf(?:e)?|Heiterkeit|Lachen|Widerspruch|Unruhe|Gegenruf|[^()\n]{1,90}\[[^\]]+\]:)[^()]*(?:\([^()]*\)[^()]*)*\)/giu)) {
        sections.push([cursor, remark.index, false], [remark.index, remark.index + remark[0].length, true]);
        cursor = remark.index + remark[0].length;
      }
    }
    sections.push([cursor, body.length, false]);
    for (const [left, right, remark] of sections) {
      const piece = body.slice(left, right);
      if (!piece.trim()) continue;
      const start = paragraphStart + left + piece.length - piece.trimStart().length;
      const end = start + piece.trim().length;
      if (remark) {sentences.push({start, end}); continue;}
      const parts = segmentation === 'line'
        ? Array.from(piece.matchAll(/[^\n]+/g), line => {
          const base = paragraphStart + left + line.index;
          return {start: base + line[0].length - line[0].trimStart().length, end: base + line[0].trimEnd().length};
        }).filter(line => line.end > line.start)
        : segmentation === 'paragraph' ? [{start, end}] : sentenceRanges(piece.trim(), start);
      for (const part of parts) {
        const first = sentences.length;
        if (segmentation === 'sentence') sentences.push(part);
        else sentences.push(...sentenceRanges(text.slice(part.start, part.end), part.start));
        sampleUnits.push({...part, paragraph, paragraphStart, paragraphEnd, metadata, first, last: sentences.length - 1});
      }
    }
    paragraph++;
  }
  for (const unit of sampleUnits) {
    const before = Math.min(radius, unit.first);
    const after = Math.min(radius, sentences.length - 1 - unit.last);
    unit.context = {start: sentences[unit.first - before].start, end: sentences[unit.last + after].end, before, after};
    delete unit.first;
    delete unit.last;
  }
  return {text, segmentation, sampleUnits};
}

function sampleFields(item, unit, context) {
  return [item.text.slice(context.start, unit.start).trim(), item.text.slice(unit.start, unit.end),
    item.text.slice(unit.end, context.end).trim()];
}

function encodeCsv(headers, rows) {
  const cell = (value) => {
    const raw = String(value ?? '');
    const spreadsheetSafe = typeof value === 'string' && /^[\s\uFEFF]*(?:[=+@-]|[\uFF1D\uFF0B\uFF20\uFF0D])|^[\t\r\n]/.test(raw) ? `'${raw}` : raw;
    return `"${spreadsheetSafe.replaceAll('"', '""')}"`;
  };
  return '\uFEFF' + [headers, ...rows].map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n';
}

if (typeof module !== 'undefined') module.exports = {sourceIdentity, cleanTranscript, transcriptSamples, sampleFields, encodeCsv};
